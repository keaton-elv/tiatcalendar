import { redirect } from "react-router";
import type { Route } from "./+types/auth-callback";
import { createSession, exchangeCodeForProfile, findAllowedUser, oauthStateCookie, safeNext } from "~/lib/auth.server";

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const saved = (await oauthStateCookie.parse(request.headers.get("Cookie"))) as { state: string; next: string } | null;
  const clearState = await oauthStateCookie.serialize("", { maxAge: 0 });

  if (!code || !state || !saved || saved.state !== state) {
    return redirect("/login?error=state", { headers: { "Set-Cookie": clearState } });
  }

  let profile;
  try {
    profile = await exchangeCodeForProfile(request, code);
  } catch (err) {
    console.error(err);
    return redirect("/login?error=google", { headers: { "Set-Cookie": clearState } });
  }
  if (!profile.email || profile.email_verified === false) {
    return redirect("/login?error=google", { headers: { "Set-Cookie": clearState } });
  }

  const user = await findAllowedUser(profile);
  if (!user) return redirect("/login?error=not-allowed", { headers: { "Set-Cookie": clearState } });

  const headers = new Headers();
  headers.append("Set-Cookie", await createSession(user.id));
  headers.append("Set-Cookie", clearState);
  return redirect(safeNext(saved.next), { headers });
}
