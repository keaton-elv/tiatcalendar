import { env } from "cloudflare:workers";

export type Role = "staff" | "admin";

export type User = {
  id: string;
  email: string;
  name: string | null;
  picture: string | null;
  role: Role;
  active: number;
  ics_token: string;
  created_at: string;
  last_login_at: string | null;
};

export type Event = {
  id: string;
  source: "luma" | "manual";
  external_uid: string | null;
  title: string;
  description: string | null;
  url: string | null;
  location: string | null;
  start_at: string;
  end_at: string;
  needed: number;
  status: "active" | "cancelled";
  hidden: number;
  series_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type Assignment = {
  id: string;
  event_id: string;
  user_id: string;
  start_at: string | null;
  end_at: string | null;
  note: string | null;
  created_at: string;
};

export const db = () => env.DB;
export const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

export function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return btoa(String.fromCharCode(...buf))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function getMeta(key: string): Promise<string | null> {
  const row = await db().prepare("SELECT value FROM meta WHERE key = ?").bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  await db()
    .prepare("INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, value)
    .run();
}
