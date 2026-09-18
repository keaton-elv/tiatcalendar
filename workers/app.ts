import { createRequestHandler } from "react-router";
import { pruneSessions } from "~/lib/auth.server";
import { syncLuma } from "~/lib/luma.server";

const requestHandler = createRequestHandler(() => import("virtual:react-router/server-build"), import.meta.env.MODE);

export default {
  async fetch(request) {
    return requestHandler(request);
  },
  // Cron trigger (see wrangler.jsonc): keeps the Luma events fresh.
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
