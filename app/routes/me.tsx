import { Form, Link, useNavigation } from "react-router";
import type { Route } from "./+types/me";
import { AddToCalendar } from "~/components/add-to-calendar";
import { Button, Field, Notice, SectionTitle } from "~/components/ui";
import { userContext } from "~/context";
import { createUser, requireAdmin } from "~/lib/auth.server";
import { db, randomToken, type User } from "~/lib/db.server";
import { getEvent, listHidden, listShifts, unhideEvent, type HiddenSummary } from "~/lib/events.server";
import { lastLumaSync, syncLuma } from "~/lib/luma.server";
import { fmtDateTime, fmtTime } from "~/lib/time";
import { forgetTimesheets } from "~/lib/timesheet";

export function meta() {
  return [{ title: "me · staff.tiat" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  const origin = new URL(request.url).origin;
  const shifts = await listShifts({ userId: user.id, fromIso: new Date(Date.now() - 6 * 3_600_000).toISOString() });

  type Member = Pick<User, "id" | "email" | "name" | "role" | "active" | "last_login_at">;
  let admin: { users: Member[]; lastSync: string | null; hidden: HiddenSummary[] } | null = null;
  if (user.role === "admin") {
    const users = await db()
      .prepare("SELECT id, email, name, role, active, last_login_at FROM users ORDER BY active DESC, role, COALESCE(name, email)")
      .all<Member>();
    admin = { users: users.results, lastSync: await lastLumaSync(), hidden: await listHidden() };
  }

  return {
    me: { id: user.id, name: user.name ?? user.email, email: user.email, role: user.role },
    shifts: shifts.map((s) => ({
      id: s.id,
      eventId: s.event.id,
      title: s.event.title,
      status: s.event.status,
      start: s.start_at ?? s.event.start_at,
      end: s.end_at ?? s.event.end_at,
      note: s.note,
      location: s.event.location,
      eventUrl: s.event.url,
    })),
    icsUrl: `${origin}/ics/${user.ics_token}.ics`,
    icsAllUrl: `${origin}/ics/${user.ics_token}/all.ics`,
    admin,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const user = context.get(userContext)!;
  const form = await request.formData();
  const intent = String(form.get("intent"));

  if (intent === "reset_feeds") {
    await db().prepare("UPDATE users SET ics_token = ?1 WHERE id = ?2").bind(randomToken(24), user.id).run();
    return { ok: "new feed links made. re-subscribe on any calendar that used the old ones" };
  }

  if (intent === "set_name") {
    const name = String(form.get("name") ?? "").trim().slice(0, 60);
    if (!name) return { error: "name can't be empty" };
    await db().prepare("UPDATE users SET name = ?1 WHERE id = ?2").bind(name, user.id).run();
    return { ok: `hi ${name}!` };
  }

  requireAdmin(user);
  switch (intent) {
    case "add_user": {
      const email = String(form.get("email") ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "that doesn't look like an email" };
      const existing = await db().prepare("SELECT id FROM users WHERE email = ?1").bind(email).first();
      if (existing) return { error: "already on the list!" };
      await createUser({ email, role: form.get("role") === "admin" ? "admin" : "staff" });
      return { ok: `added ${email} <3` };
    }
    case "set_role": {
      const id = String(form.get("user_id"));
      if (id === user.id) return { error: "you can't change your own role" };
      const role = form.get("role") === "admin" ? "admin" : "staff";
      await db().prepare("UPDATE users SET role = ?1 WHERE id = ?2").bind(role, id).run();
      return { ok: "role updated" };
    }
    case "toggle_active": {
      const id = String(form.get("user_id"));
      if (id === user.id) return { error: "you can't remove yourself" };
      await db().prepare("UPDATE users SET active = 1 - active WHERE id = ?1").bind(id).run();
      await db().prepare("DELETE FROM sessions WHERE user_id = ?1").bind(id).run();
      return { ok: "updated" };
    }
    case "unhide": {
      const event = await getEvent(String(form.get("event_id")));
      if (!event) return { error: "that event is gone" };
      await unhideEvent(event);
      return { ok: `“${event.title}” is back` };
    }
    case "sync": {
      try {
        const r = await syncLuma();
        return { ok: `synced luma: ${r.total} events, ${r.upserted} changed, ${r.cancelled} cancelled` };
      } catch (err) {
        return { error: `luma sync failed: ${(err as Error).message}` };
      }
    }
    default:
      return { error: "unknown action" };
  }
}

export default function Me({ loaderData, actionData }: Route.ComponentProps) {
  const { me, shifts, icsUrl, icsAllUrl, admin } = loaderData;
  const busy = useNavigation().state !== "idle";

  return (
    <div className="flex flex-col gap-8">
      <header>
        <div className="flex items-baseline justify-between">
          <h1 className="break-words text-3xl font-semibold leading-tight">{me.name}</h1>
          <Form method="post" action="/logout" onSubmit={forgetTimesheets}>
            <Button type="submit" variant="ghost" className="whitespace-nowrap px-2 py-1 text-sm">
              sign out
            </Button>
          </Form>
        </div>
        <p className="text-muted">
          {me.email} · {me.role}
        </p>
        <details className="mt-2">
          <summary className="cursor-pointer text-muted underline">change name</summary>
          <Form method="post" className="mt-2 flex items-end gap-2">
            <input type="hidden" name="intent" value="set_name" />
            <Field label="what should we call you?">
              <input name="name" defaultValue={me.name} required maxLength={60} />
            </Field>
            <Button type="submit" variant="secondary" disabled={busy} className="whitespace-nowrap">
              save
            </Button>
          </Form>
        </details>
      </header>

      {actionData && "error" in actionData && <Notice tone="error">{actionData.error}</Notice>}
      {actionData && "ok" in actionData && <Notice>{actionData.ok}</Notice>}

      <section>
        <SectionTitle
          right={
            <Link to="/timesheet" className="text-muted underline">
              time sheet →
            </Link>
          }
        >
          your shifts
        </SectionTitle>
        {shifts.length === 0 && <p className="text-muted">nothing yet!</p>}
        <ul>
          {shifts.map((s) => (
            <li key={s.id} className="border-b border-faint py-2">
              <Link to={`/events/${s.eventId}`} className="block hover:bg-faint">
                <div className={`text-xl font-medium ${s.status === "cancelled" ? "line-through text-muted" : ""}`}>{s.title}</div>
                <div className="text-muted">
                  {fmtDateTime(s.start)} to {fmtTime(s.end)}
                  {s.note && <> · “{s.note}”</>}
                </div>
              </Link>
              {s.status === "active" && (
                <div className="mt-1">
                  <AddToCalendar shift={s} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <SectionTitle>calendar feeds</SectionTitle>
        <p className="mb-3 text-muted">automatically add shifts to your calendar</p>
        <div className="flex flex-col gap-3">
          {[
            { label: "my shifts", url: icsUrl },
            { label: "everyone's shifts", url: icsAllUrl },
          ].map((feed) => (
            <div key={feed.label} className="card flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-xl">{feed.label}</span>
              <span className="flex shrink-0 gap-2">
                <a href={feed.url.replace(/^https?:/, "webcal:")} className="rounded-md border border-ink px-3 py-1 font-semibold hover:bg-ink hover:text-paper">
                  apple
                </a>
                <a
                  href={`https://calendar.google.com/calendar/r?cid=${feed.url.replace(/^https?:/, "webcal:")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-md border border-ink px-3 py-1 font-semibold hover:bg-ink hover:text-paper"
                >
                  google
                </a>
              </span>
            </div>
          ))}
          <details className="text-sm text-muted">
            <summary className="cursor-pointer">feed urls, if you'd rather paste them</summary>
            <code className="mt-1 block break-all">{icsUrl}</code>
            <code className="mt-1 block break-all">{icsAllUrl}</code>
            <p className="mt-1">keep these private, they're your keys! google checks feeds a few times a day, apple more often.</p>
            <Form method="post" className="mt-2">
              <input type="hidden" name="intent" value="reset_feeds" />
              <Button type="submit" variant="ghost" className="px-2 py-1 text-sm" disabled={busy}>
                reset my feed links
              </Button>
            </Form>
          </details>
        </div>
      </section>

      {admin && (
        <section>
          <SectionTitle>luma</SectionTitle>
          <Form method="post" className="flex items-center justify-between gap-3">
            <input type="hidden" name="intent" value="sync" />
            <span className="text-muted">last sync: {admin.lastSync ? fmtDateTime(admin.lastSync) : "never"}</span>
            <Button type="submit" variant="secondary" disabled={busy} className="whitespace-nowrap px-3 py-1 text-sm">
              sync now
            </Button>
          </Form>
        </section>
      )}

      {admin && admin.hidden.length > 0 && (
        <section>
          <SectionTitle>hidden</SectionTitle>
          <ul>
            {admin.hidden.map((h) => (
              <li key={h.sampleId} className="flex items-center justify-between gap-3 border-b border-faint py-2">
                <div className="min-w-0">
                  <div className="truncate text-xl font-medium">{h.title}</div>
                  <div className="text-sm text-muted">
                    {h.byTitle ? `all · ${h.count} upcoming` : fmtDateTime(h.start_at)}
                  </div>
                </div>
                <Form method="post">
                  <input type="hidden" name="intent" value="unhide" />
                  <input type="hidden" name="event_id" value={h.sampleId} />
                  <Button type="submit" variant="ghost" className="px-2 py-1 text-xs" disabled={busy}>
                    unhide
                  </Button>
                </Form>
              </li>
            ))}
          </ul>
        </section>
      )}

      {admin && (
        <section>
          <SectionTitle>team</SectionTitle>
          <ul className="mb-4">
            {admin.users.map((u) => (
              <li key={u.id} className={`flex items-center justify-between gap-2 border-b border-faint py-2 ${u.active ? "" : "opacity-50"}`}>
                <div className="min-w-0">
                  <div className="truncate text-xl font-medium">{u.name ?? u.email}</div>
                  <div className="truncate text-sm text-muted">
                    {u.email} · {u.last_login_at ? "signed in" : "hasn't signed in yet"}
                  </div>
                </div>
                {u.id !== me.id && (
                  <div className="flex shrink-0 gap-1">
                    <Form method="post">
                      <input type="hidden" name="intent" value="set_role" />
                      <input type="hidden" name="user_id" value={u.id} />
                      <input type="hidden" name="role" value={u.role === "admin" ? "staff" : "admin"} />
                      <Button type="submit" variant="ghost" className="px-2 py-1 text-xs" disabled={busy}>
                        {u.role === "admin" ? "admin ✓" : "staff"}
                      </Button>
                    </Form>
                    <Form method="post">
                      <input type="hidden" name="intent" value="toggle_active" />
                      <input type="hidden" name="user_id" value={u.id} />
                      <Button type="submit" variant="ghost" className="px-2 py-1 text-xs" disabled={busy}>
                        {u.active ? "remove" : "restore"}
                      </Button>
                    </Form>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Form method="post" className="card flex flex-col gap-3 p-3">
            <input type="hidden" name="intent" value="add_user" />
            <div className="text-xl font-semibold">add someone +</div>
            <Field label="google email">
              <input type="email" name="email" required placeholder="name@gmail.com" />
            </Field>
            <Field label="role">
              <select name="role" defaultValue="staff">
                <option value="staff">staff</option>
                <option value="admin">admin</option>
              </select>
            </Field>
            <Button type="submit" disabled={busy}>
              add
            </Button>
          </Form>
        </section>
      )}
    </div>
  );
}
