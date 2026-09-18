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

## First deploy

1. **Create the database.** `npx wrangler d1 create tiat-staff`, then paste the
   printed `database_id` into `wrangler.jsonc`. Run `npm run db:migrate`.

2. **Create a Google OAuth client.** In [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
   create a project, configure the OAuth consent screen as External with only the
   default scopes (email, profile, openid) so no verification review is needed, publish it,
   then create an OAuth client of type Web application. Add
   `https://<your-domain>/auth/callback` (and `http://localhost:5173/auth/callback`
   for local testing) as authorized redirect URIs.

3. **Configure the Worker.** In `wrangler.jsonc` set `GOOGLE_CLIENT_ID` and
   `ADMIN_EMAILS` (comma-separated Google emails that become admins on first sign-in).
   Then `npx wrangler secret put GOOGLE_CLIENT_SECRET`.

4. **Deploy.** `npm run deploy`. Or connect the repo in the Cloudflare dashboard
   under Workers & Pages → Create → Import a repository, which redeploys on every push.
   Set the build command to `npm run build` and the deploy command to `npx wrangler deploy`.

5. **Custom domain.** In the Worker's settings add a custom domain such as
   `staff.tiat.place`, then add that callback URL to the Google OAuth client.

After that, sign in as an admin, open **Me**, and add everyone's Google email under
"the team".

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
