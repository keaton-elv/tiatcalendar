# staff.tiat — notes for coding agents

Shift board for the tiat gallery. Events come from the public Luma ICS feed; staff
sign up for slots; admins manage the team and hide events that never need staff.
Read the README first for what the app does and how to run it. This file is about
how to change it well.

## Stack, on purpose

- React Router v8 framework mode on Cloudflare Workers. Routes are in `app/routes/`,
  one file per screen, registered in `app/routes.ts`. Types come from
  `./+types/<route>`; run `npm run typecheck` to regenerate them.
- D1 via the raw binding (`env.DB` from `cloudflare:workers`). **No ORM.** Queries
  live in `app/lib/*.server.ts` and are always parameterised (`?1`, `?2`).
- **No auth library.** Google OAuth and sessions are hand-rolled in
  `app/lib/auth.server.ts`. Do not add one.
- Tailwind v4 with the theme tokens in `app/app.css`. No component library.
- Dependencies are deliberately few. Adding one needs a reason it cannot be done
  in ~50 lines; it must run on Workers (no Node APIs).

## Where things are

```
app/routes/          week (index), event, event-new, event-edit, me, timesheet, login, logout,
                     auth-google, auth-callback, dev-login, ics-mine, ics-all, shift-ics
app/routes/app-layout.tsx   auth gate, Luma + gallery hours refresh, marquee, bottom nav
app/lib/auth.server.ts      OAuth, sessions, allowlist, safeNext
app/lib/luma.server.ts      ICS parser + sync (upserts only changed rows, re-applies hidden titles)
app/lib/gallery-hours.server.ts  weekly gallery hours, kept on the board 30 days ahead (same upsert as Luma)
app/lib/events.server.ts    events, assignments, hide/unhide queries
app/lib/ics.server.ts       outbound calendar feeds
app/lib/time.ts             UTC storage <-> America/Los_Angeles display
app/lib/staffing.ts         pill state from needed/claimed (client-safe)
app/lib/timesheet.ts        time sheet hours, hand fixes, totals, rate, Mercury inbox, copy text (client-safe)
app/lib/timesheet.server.ts worked shifts and saved time sheet details
app/components/ui.tsx       Pill, Button, LinkButton, Field, SectionTitle, Notice
migrations/                 plain SQL, numbered, applied by Wrangler
workers/app.ts              request wrapper (security headers, cross-site check) + cron
```

## Rules that keep it working

- **Times.** Store UTC ISO strings (`2026-09-20T02:00:00.000Z`). Display through
  `app/lib/time.ts` only. Never use `Date` formatting directly; it breaks SSR
  hydration and timezones.
- **Migrations are additive.** Add columns and tables; never drop or rename in a
  migration. They run automatically before every deploy (`npm run db:migrate` is
  in the Cloudflare deploy command). After adding one, run `npm run db:migrate:local`.
- **Every route action checks permissions itself.** `context.get(userContext)` gives
  the user; `requireAdmin(user)` for admin-only intents. The layout only ensures
  someone is signed in.
- **Forms use `intent`.** One `<Form method="post">` per action, a hidden or button
  `name="intent"`. Never put a hidden `intent` in a form that also has an
  `intent` button (the hidden one wins).
- **Luma is the source of truth for Luma events.** Only `needed`, `hidden` and
  assignments are ours; everything else gets overwritten by the next sync.
  Events gone from the feed become `cancelled`, never deleted.
- **Gallery hours come from the schedule** in `app/lib/gallery-hours.server.ts`, not from
  people. They are manual events with a `gallery-hours:<date>` `external_uid`; like Luma,
  only `needed`, `hidden` and assignments are ours, they can't be edited or deleted,
  and days that stop being open become `cancelled`. Change the hours there.
- **Hidden events** disappear from the week, ticker and team feed, but stay on the
  Me page and personal feed of anyone already signed up.
- **Bank details stay in the browser.** The time sheet keeps routing and account
  numbers in `localStorage`, per person, cleared on sign-out. Never send them to
  the server or store them in D1. The mailing address, hand fixes and added hours
  live there too.
- **D1 write budget.** The sync must not write unchanged rows (see the upsert
  `WHERE` clause). Keep it that way.
- **Security headers and the cross-site check** live in `workers/app.ts`. If you
  add an external script or image host, extend the CSP there.
- `import.meta.env.DEV` guards dev-only code (`dev-login`). It is compiled out of
  production.

## Copy and design

- Lowercase, short, no explaining features inside the app. A label, not a sentence.
  If a screen needs a sentence, ask the humans for the wording.
- Yellow (`bg-yellow`, `.hl`) is only for things that need attention: the ticker,
  the "nobody!" pill, today, the primary button. Not for decoration.
- Mobile first, single column, max width `max-w-md`. Check at 390px.
- Match tiat.place: Barlow Condensed, light borders (`border-faint`), rounded cards
  (`.card`), tags (`.tag`), hover moves the border to `border-mid`, no shadows.

## Workflow

- Work on a branch. Merging to `main` deploys to production automatically.
- Before pushing: `npm run typecheck`, then click through the change with the dev
  server (`npm run dev`, dev login at `/dev/login`). Playwright is not set up;
  manual check is fine.
- Keep commits small and messages plain. Do not put model names in commits.
- Secrets: `GOOGLE_CLIENT_SECRET` is a Wrangler secret; never in the repo.
  `.dev.vars` is git-ignored.
