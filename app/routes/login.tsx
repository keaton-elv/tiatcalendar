import { env } from "cloudflare:workers";
import { redirect } from "react-router";
import type { Route } from "./+types/login";
import { Notice } from "~/components/ui";
import { userContext } from "~/context";
import { googleConfigured } from "~/lib/auth.server";

export function meta() {
  return [{ title: "Sign in · tiat staff" }];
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
  "not-allowed": "That Google account is not on the staff list. Ask Ash to add it.",
  state: "Sign-in got interrupted. Try again.",
  google: "Google sign-in failed. Try again.",
};

export default function Login({ loaderData }: Route.ComponentProps) {
  const { error, next, google, devLogin } = loaderData;
  const q = next ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div>
        <h1 className="text-5xl font-bold uppercase leading-none">
          tiat <span className="hl">staff</span>
        </h1>
        <p className="mt-2 text-xl text-muted">Who is opening, who is working, what still needs someone.</p>
      </div>

      {error && <Notice tone="error">{errors[error] ?? "Something went wrong."}</Notice>}

      {google ? (
        <a href={`/auth/google${q}`} className="block border-2 border-ink bg-yellow px-4 py-3 text-center text-xl font-bold uppercase hover:bg-ink hover:text-yellow">
          Sign in with Google
        </a>
      ) : (
        <Notice tone="error">Google sign-in is not configured yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.</Notice>
      )}

      {devLogin && (
        <a href={`/dev/login${q}`} className="text-center text-muted underline">
          Dev login (no Google)
        </a>
      )}
    </main>
  );
}
