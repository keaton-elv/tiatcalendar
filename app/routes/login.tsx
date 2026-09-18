import { env } from "cloudflare:workers";
import { redirect } from "react-router";
import type { Route } from "./+types/login";
import { Notice } from "~/components/ui";
import { userContext } from "~/context";
import { googleConfigured } from "~/lib/auth.server";

export function meta() {
  return [{ title: "staff.tiat" }];
}

export function loader({ request, context }: Route.LoaderArgs) {
  if (context.get(userContext)) throw redirect("/");
  const url = new URL(request.url);
  return {
    error: url.searchParams.get("error"),
    next: url.searchParams.get("next") ?? "",
    google: googleConfigured(),
    devLogin: import.meta.env.DEV && env.DEV_LOGIN === "1",
  };
}

const errors: Record<string, string> = {
  "not-allowed": "that google account isn't on the team list yet. ask ash to add it!",
  state: "sign-in got interrupted, try again?",
  google: "google sign-in failed, try again?",
};

export default function Login({ loaderData }: Route.ComponentProps) {
  const { error, next, google, devLogin } = loaderData;
  const q = next ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div>
        <h1 className="text-5xl font-bold leading-none">
          staff.<span className="hl">tiat</span>
        </h1>
        <p className="mt-2 text-xl text-muted">who's opening, who's working, what still needs someone &lt;3</p>
      </div>

      {error && <Notice tone="error">{errors[error] ?? "something went wrong"}</Notice>}

      {google ? (
        <a href={`/auth/google${q}`} className="block rounded-lg bg-yellow px-4 py-3 text-center text-xl font-bold hover:bg-ink hover:text-yellow">
          sign in with google
        </a>
      ) : (
        <Notice tone="error">google sign-in isn't configured yet. set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.</Notice>
      )}

      {devLogin && (
        <a href={`/dev/login${q}`} className="text-center text-muted underline">
          dev login (no google)
        </a>
      )}
    </main>
  );
}
