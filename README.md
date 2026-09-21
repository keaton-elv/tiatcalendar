# staff.tiat

Who is opening, who is working, what still needs someone. A small shift board for
[tiat](https://www.tiat.place) that pulls events from the public
[Luma calendar](https://luma.com/tiat), lets staff sign up for slots, and publishes
everyone's shifts as a calendar feed you can subscribe to on your phone.

- Sign in with Google, restricted to an allowlist admins manage in the app. People pick their own display name.
- Luma events sync every 10 minutes (no Luma API key needed, it reads the public ICS feed).
- Every event needs at least one person. Admins can raise the number.
- Anyone can add events that are not on Luma (installs, private viewings, cleanup days).
- Claims carry optional arrive/leave times and a note.
- Admins can hide events that never need staff, one at a time or every event with that title, including future dates.
- Per-person and all-staff ICS feeds for Google Calendar or Apple Calendar.

## Stack

React Router v8 (framework mode) on Cloudflare Workers, D1 for the database,
Tailwind for styling. No ORM, no auth library: Google OAuth is about 80 lines in
`app/lib/auth.server.ts`. Everything fits comfortably in Cloudflare's free tier.

## Local development

```sh
npm install
cp .dev.vars.example .dev.vars   # DEV_LOGIN=1 lets you sign in without Google
npm run db:migrate:local
npm run dev
```

Open http://localhost:5173, use "Dev login" on the sign-in page, and the first
page load pulls the real Luma feed into your local database.

Other scripts:

| Script | What it does |
| --- | --- |
| `npm run typecheck` | Regenerates Cloudflare and route types, then runs `tsc` |
| `npm run db:migrate:local` | Applies `migrations/*.sql` to the local D1 |
| `npm run db:migrate` | Applies migrations to the production D1 |
| `npm run deploy` | Builds and deploys with Wrangler |

## Deploying

Pushes to `main` deploy automatically through Cloudflare's GitHub integration.
The deploy command there runs the database migrations first, then deploys:

```
npx wrangler d1 migrations apply tiat-staff --remote && npx wrangler deploy
```

So the whole release process is: merge to `main`. Nothing else to run.

Day-to-day work happens on a branch and gets merged when it is ready. To try
a change before merging, run it locally (see above).

## One-time setup (already done)

Kept for reference in case the Worker ever has to be recreated.

1. **Database.** `npx wrangler d1 create tiat-staff`, paste the printed
   `database_id` into `wrangler.jsonc`.

2. **Google OAuth client.** In [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
   create a project, configure the OAuth consent screen as External with only the
   default scopes (email, profile, openid) so no verification review is needed, publish it,
   then create an OAuth client of type Web application. Add
   `https://<your-domain>/auth/callback` (and `http://localhost:5173/auth/callback`
   for local testing) as authorized redirect URIs.

3. **Worker config.** In `wrangler.jsonc` set `GOOGLE_CLIENT_ID` and
   `ADMIN_EMAILS` (comma-separated Google emails that become admins on first sign-in).
   Then `npx wrangler secret put GOOGLE_CLIENT_SECRET`.

4. **GitHub integration.** Workers & Pages → the Worker → Settings → Builds:
   connect the repo, production branch `main`, deploy command as above.

5. **Custom domain.** In the Worker's settings add a custom domain such as
   `staff.tiat.place`, then add that callback URL to the Google OAuth client.

After that, sign in as an admin, open **Me**, and add everyone's Google email under
"team".

## How it fits together

```
app/routes/         one file per screen: week, event, event-new/edit, me, login, auth-*, ics-*
app/lib/
  auth.server.ts    Google OAuth, sessions, allowlist check
  luma.server.ts    ICS parser and sync (upserts only changed rows)
  events.server.ts  event and assignment queries
  ics.server.ts     outbound calendar feeds
  time.ts           UTC storage, gallery-local display (America/Los_Angeles)
migrations/         plain SQL, applied with Wrangler
workers/app.ts      request handler plus the cron `scheduled` hook
```

Timestamps are stored as UTC ISO strings and displayed in the gallery's timezone,
set in `app/lib/time.ts`.

Luma events that disappear from the feed are marked cancelled rather than deleted,
so anyone booked on them can still see what happened.

## Security notes

- Sign-in is Google OAuth with the basic profile scopes only. The email must be on
  the allowlist (or in `ADMIN_EMAILS`) to get a session. Removing someone from the
  team also deletes their sessions.
- Sessions are 32 random bytes, stored hashed, in an HttpOnly, Secure, SameSite=Lax
  cookie for 30 days. Expired rows are pruned by the cron.
- State-changing requests are rejected when the browser marks them cross-site,
  on top of the SameSite cookie. Post-login redirects only accept same-origin paths.
- Every response carries HSTS, nosniff, frame-ancestors none, a moderate CSP and
  noindex. All SQL is parameterised. Luma URLs are only rendered if they are http(s).
- Calendar feed URLs are unauthenticated by design (calendar apps cannot log in),
  so each contains a per-person 192-bit secret. They stop working when the person
  is removed, and anyone can regenerate theirs from the Me page.
- The dev login route is compiled out of production builds.
