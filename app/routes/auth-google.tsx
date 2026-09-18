import { redirect } from "react-router";
import type { Route } from "./+types/auth-google";
import { googleAuthUrl, googleConfigured, oauthStateCookie } from "~/lib/auth.server";
import { randomToken } from "~/lib/db.server";

export async function loader({ request }: Route.LoaderArgs) {
  if (!googleConfigured()) throw redirect("/login");
  const next = new URL(request.url).searchParams.get("next") ?? "/";
  const state = randomToken(16);
  return redirect(googleAuthUrl(request, state), {
    headers: { "Set-Cookie": await oauthStateCookie.serialize({ state, next: next.startsWith("/") ? next : "/" }) },
  });
}
