import { createCookie, redirect } from "react-router";
import { env } from "cloudflare:workers";
import { db, newId, nowIso, randomToken, sha256Hex, type Role, type User } from "./db.server";

const SESSION_DAYS = 30;
const secure = import.meta.env.PROD;

export const sessionCookie = createCookie("tiat_session", {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  secure,
  maxAge: SESSION_DAYS * 86_400,
});

export const oauthStateCookie = createCookie("tiat_oauth", {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  secure,
  maxAge: 600,
});

export async function getUserFromRequest(request: Request): Promise<User | null> {
  const token = (await sessionCookie.parse(request.headers.get("Cookie"))) as string | null;
  if (!token) return null;
  const id = await sha256Hex(token);
  const row = await db()
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ?1 AND s.expires_at > ?2 AND u.active = 1`,
    )
    .bind(id, nowIso())
    .first<User>();
  return row ?? null;
}

/** Creates a session row and returns the Set-Cookie header value. */
export async function createSession(userId: string): Promise<string> {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  await db()
    .prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)")
    .bind(await sha256Hex(token), userId, expires, nowIso())
    .run();
  return sessionCookie.serialize(token);
}

export async function destroySession(request: Request): Promise<string> {
  const token = (await sessionCookie.parse(request.headers.get("Cookie"))) as string | null;
  if (token) {
    await db().prepare("DELETE FROM sessions WHERE id = ?1").bind(await sha256Hex(token)).run();
  }
  return sessionCookie.serialize("", { maxAge: 0 });
}

export async function pruneSessions(): Promise<void> {
  await db().prepare("DELETE FROM sessions WHERE expires_at < ?1").bind(nowIso()).run();
}

export function requireAdmin(user: User | null): asserts user is User & { role: "admin" } {
  if (!user || user.role !== "admin") throw new Response("Forbidden", { status: 403 });
}

// ---- Google OAuth (authorization code flow, sign-in only) ----

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";

export function googleConfigured(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function redirectUri(request: Request): string {
  return new URL("/auth/callback", request.url).toString();
}

export function googleAuthUrl(request: Request, state: string): string {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(request),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `${GOOGLE_AUTH}?${params}`;
}

export type GoogleProfile = { email: string; email_verified: boolean; name?: string; picture?: string };

export async function exchangeCodeForProfile(request: Request, code: string): Promise<GoogleProfile> {
  const tokenRes = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: redirectUri(request),
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) throw new Error(`Google token exchange failed: ${tokenRes.status} ${await tokenRes.text()}`);
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  const infoRes = await fetch(GOOGLE_USERINFO, { headers: { Authorization: `Bearer ${access_token}` } });
  if (!infoRes.ok) throw new Error(`Google userinfo failed: ${infoRes.status}`);
  return (await infoRes.json()) as GoogleProfile;
}

/**
 * The allowlist check. Returns the user if their email is on the list (or in ADMIN_EMAILS,
 * which bootstraps the first admin), updating name/picture from Google. Null otherwise.
 */
export async function findAllowedUser(profile: GoogleProfile): Promise<User | null> {
  const email = profile.email.trim().toLowerCase();
  let user = await db().prepare("SELECT * FROM users WHERE email = ?1").bind(email).first<User>();

  if (!user) {
    const admins = (env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!admins.includes(email)) return null;
    user = await createUser({ email, name: profile.name ?? null, role: "admin" });
  }
  if (!user.active) return null;

  // Google only fills in a blank name; a name set by an admin or by the person themselves wins.
  const name = user.name || profile.name || null;
  await db()
    .prepare("UPDATE users SET name = ?1, picture = ?2, last_login_at = ?3 WHERE id = ?4")
    .bind(name, profile.picture ?? null, nowIso(), user.id)
    .run();
  return { ...user, name, picture: profile.picture ?? null };
}

export async function createUser(input: { email: string; name?: string | null; role?: Role }): Promise<User> {
  const user: User = {
    id: newId(),
    email: input.email.trim().toLowerCase(),
    name: input.name ?? null,
    picture: null,
    role: input.role ?? "staff",
    active: 1,
    ics_token: randomToken(24),
    created_at: nowIso(),
    last_login_at: null,
  };
  await db()
    .prepare(
      `INSERT INTO users (id, email, name, picture, role, active, ics_token, created_at)
       VALUES (?1, ?2, ?3, NULL, ?4, 1, ?5, ?6)`,
    )
    .bind(user.id, user.email, user.name, user.role, user.ics_token, user.created_at)
    .run();
  return user;
}

/** Only same-origin paths are allowed as post-login destinations. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || /^\/[\/\\]/.test(next)) return "/";
  return next;
}

export function loginRedirect(request: Request): never {
  const url = new URL(request.url);
  const next = url.pathname + url.search;
  throw redirect(next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login");
}
