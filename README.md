# staff.tiat

Who is opening, who is working, what still needs someone. A small shift board for
[tiat](https://www.tiat.place): events come from the public
[Luma calendar](https://luma.com/tiat), staff sign up for slots, and shifts can be
subscribed to from a phone calendar.

Live at https://tiat-staff.keatonelvins.workers.dev

## What it does

- Sign in with Google. Only emails on the team list can get in; admins add people
  from the Me page. Everyone picks their own display name.
- Luma events sync every 10 minutes from the public feed. No Luma account needed.
- Gallery hours (Thursday and Friday 2–6, Saturday 12–5) are on the board for the
  next 30 days without anyone adding them. Admins hide a day the gallery is closed. To
  change the hours, edit `app/lib/gallery-hours.server.ts`; upcoming days follow.
- Every event needs at least one person. Admins can raise the number.
- Sign up with optional arrive/leave times and a note. Overbooking is allowed.
- Add events that are not on Luma (installs, private viewings, cleanup days).
- Admins can hide events that never need staff, one date or every date with that name.
- Calendar feeds for your shifts and for everyone's, plus per-shift "add to
  calendar" buttons for Google and Apple.
- Time sheets for invoicing, built from your shifts (Me → time sheet). Pick the
  dates, fix any day's hours or add hours that weren't on the board, then save it
  as a PDF and email it to tiat@ap.mercury.com, where Mercury turns it into a bill.
  Fixes change the sheet, not the shifts, and are kept in the browser. The rate is $22/hour for everyone. Your name is remembered;
  your address and bank details (routing and account number) are only kept in the browser until
  you sign out, never on the server.

## Run it locally

Needs Node 22+.

```sh
git clone https://github.com/keatonelvins/tiatcalendar
cd tiatcalendar
npm install
cp .dev.vars.example .dev.vars   # enables the dev login
npm run db:migrate:local
npm run dev
```

Open http://localhost:5173 and use **dev login** on the sign-in page to become
anyone, including a fresh admin. The first page load pulls the real Luma feed into
a local database. To see it on your phone, run `npm run dev -- --host`.

## Ship a change

Merging to `main` deploys to production. Cloudflare builds the repo, runs any new
database migrations, then deploys. Nothing to run by hand.

Small copy fixes can go straight to `main`. Anything bigger: branch, run it locally,
merge when it looks right.

## Working with a coding agent

Point it at this repo. Conventions and the map of the code are in
[CLAUDE.md](./CLAUDE.md) (Codex and others read the same file through
[AGENTS.md](./AGENTS.md)). The short version: run `npm run typecheck` before pushing,
keep in-app text to a minimum, and ask a human for wording.

## Useful scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server with a local database |
| `npm run typecheck` | Regenerates types, runs `tsc` |
| `npm run db:migrate:local` | Applies new migrations to the local database |
| `npm run db:migrate` | Applies them to production (the deploy does this for you) |
| `npm run deploy` | Manual deploy from a laptop, normally not needed |

## Infrastructure, for reference

Everything runs on Cloudflare's free tier: a Worker, a D1 database, a cron trigger.
Set up once, kept here in case it ever has to be recreated.

1. **Database.** `npx wrangler d1 create tiat-staff`, paste the printed
   `database_id` into `wrangler.jsonc`.
2. **Google OAuth client.** In [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
   create a project, an External consent screen with only the default scopes (no
   verification review needed), publish it, then an OAuth client of type Web
   application with `https://<domain>/auth/callback` and
   `http://localhost:5173/auth/callback` as redirect URIs.
3. **Worker config.** In `wrangler.jsonc` set `GOOGLE_CLIENT_ID` and `ADMIN_EMAILS`
   (comma-separated emails that become admins on first sign-in), then
   `npx wrangler secret put GOOGLE_CLIENT_SECRET`.
4. **GitHub integration.** Workers & Pages → the Worker → Settings → Builds: connect
   the repo, production branch `main`, deploy command
   `npx wrangler d1 migrations apply tiat-staff --remote && npx wrangler deploy`.
5. **Custom domain.** Worker settings → Domains & Routes → add `staff.tiat.place`,
   then add that callback URL to the Google OAuth client.

## Security, in short

Google sign-in with basic scopes and an allowlist. Sessions are random tokens stored
hashed in an HttpOnly, Secure, SameSite=Lax cookie. Cross-site form posts are
rejected, post-login redirects are same-origin only, every response carries HSTS,
nosniff, frame-ancestors none, a CSP and noindex. All SQL is parameterised. Calendar
feed URLs contain a per-person secret, stop working when the person is removed, and
can be regenerated from the Me page. The dev login is compiled out of production.
