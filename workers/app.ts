import { createRequestHandler } from "react-router";
import { pruneSessions } from "~/lib/auth.server";
import { syncLuma } from "~/lib/luma.server";

const requestHandler = createRequestHandler(() => import("virtual:react-router/server-build"), import.meta.env.MODE);

const SECURITY_HEADERS: Record<string, string> = {
  // Only ever served over HTTPS (workers.dev and Cloudflare custom domains), so pin it.
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  // Inline scripts are needed by React Router's hydration data, so this is a moderate policy rather than a strict one.
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Rejects state-changing requests that a browser marks as coming from another site. Belt and braces over SameSite cookies. */
function isCrossSiteWrite(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") return false;
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return true;
  return false;
}

export default {
  async fetch(request) {
    if (isCrossSiteWrite(request)) return new Response("Forbidden", { status: 403 });
    const response = await requestHandler(request);
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
  // Cron trigger (see wrangler.jsonc): keeps the Luma events fresh and drops expired sessions.
  async scheduled(_controller, _env, ctx) {
    ctx.waitUntil(
      Promise.all([
        syncLuma()
          .then((r) => console.log("luma sync", r))
          .catch((err) => console.error("luma sync failed", err)),
        pruneSessions().catch((err) => console.error("session prune failed", err)),
      ]),
    );
  },
} satisfies ExportedHandler<Env>;
