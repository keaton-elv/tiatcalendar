// Secrets and .dev.vars-only settings that `wrangler types` does not know about.
interface Env {
  GOOGLE_CLIENT_SECRET?: string;
  DEV_LOGIN?: string;
}
declare namespace Cloudflare {
  interface Env {
    GOOGLE_CLIENT_SECRET?: string;
    DEV_LOGIN?: string;
  }
}
