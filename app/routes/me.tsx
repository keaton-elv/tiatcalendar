import { Form, Link, useNavigation } from "react-router";
import type { Route } from "./+types/me";
import { Button, Field, Notice, SectionTitle } from "~/components/ui";
import { userContext } from "~/context";
import { createUser, requireAdmin } from "~/lib/auth.server";
import { db, type User } from "~/lib/db.server";
import { listShifts } from "~/lib/events.server";
import { lastLumaSync, syncLuma } from "~/lib/luma.server";
import { fmtDateTime, fmtTime } from "~/lib/time";

export function meta() {
  return [{ title: "Me · tiat staff" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  const origin = new URL(request.url).origin;
  const shifts = await listShifts({ userId: user.id, fromIso: new Date(Date.now() - 6 * 3_600_000).toISOString() });

  let admin: { users: User[]; lastSync: string | null } | null = null;
  if (user.role === "admin") {
    const users = await db().prepare("SELECT * FROM users ORDER BY active DESC, role, COALESCE(name, email)").all<User>();
    admin = { users: users.results, lastSync: await lastLumaSync() };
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
    })),
    icsUrl: `${origin}/ics/${user.ics_token}.ics`,
    icsAllUrl: `${origin}/ics/${user.ics_token}/all.ics`,
    admin,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const user = context.get(userContext);
  requireAdmin(user);
  const form = await request.formData();
  const intent = String(form.get("intent"));

  switch (intent) {
    case "add_user": {
      const email = String(form.get("email") ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "That does not look like an email." };
      const existing = await db().prepare("SELECT id FROM users WHERE email = ?1").bind(email).first();
      if (existing) return { error: "Already on the list." };
      await createUser({ email, name: String(form.get("name") ?? "").trim() || null, role: form.get("role") === "admin" ? "admin" : "staff" });
      return { ok: `Added ${email}.` };
    }
    case "set_role": {
      const id = String(form.get("user_id"));
      if (id === user.id) return { error: "You cannot change your own role." };
      const role = form.get("role") === "admin" ? "admin" : "staff";
      await db().prepare("UPDATE users SET role = ?1 WHERE id = ?2").bind(role, id).run();
      return { ok: "Role updated." };
    }
    case "toggle_active": {
      const id = String(form.get("user_id"));
      if (id === user.id) return { error: "You cannot deactivate yourself." };
      await db().prepare("UPDATE users SET active = 1 - active WHERE id = ?1").bind(id).run();
      await db().prepare("DELETE FROM sessions WHERE user_id = ?1").bind(id).run();
      return { ok: "Updated." };
    }
    case "sync": {
      try {
        const r = await syncLuma();
        return { ok: `Synced Luma: ${r.total} events, ${r.upserted} changed, ${r.cancelled} cancelled.` };
      } catch (err) {
        return { error: `Luma sync failed: ${(err as Error).message}` };
      }
    }
    default:
      return { error: "Unknown action." };
  }
}

export default function Me({ loaderData, actionData }: Route.ComponentProps) {
  const { me, shifts, icsUrl, icsAllUrl, admin } = loaderData;
  const busy = useNavigation().state !== "idle";

  return (
    <div className="flex flex-col gap-8">
      <header className="flex items-baseline justify-between">
        <div>
          <h1 className="break-words text-3xl font-bold leading-tight">{me.name}</h1>
          <p className="text-muted">
            {me.email} · {me.role}
          </p>
        </div>
        <Form method="post" action="/logout">
          <Button type="submit" variant="ghost" className="whitespace-nowrap px-2 py-1 text-sm">
            Sign out
          </Button>
        </Form>
      </header>

      {actionData && "error" in actionData && <Notice tone="error">{actionData.error}</Notice>}
      {actionData && "ok" in actionData && <Notice>{actionData.ok}</Notice>}

      <section>
        <SectionTitle>Your shifts</SectionTitle>
        {shifts.length === 0 && <p className="text-muted">Nothing booked. Go claim something.</p>}
        <ul>
          {shifts.map((s) => (
            <li key={s.id} className="border-b border-faint py-2">
              <Link to={`/events/${s.eventId}`} className="block hover:bg-faint">
                <div className={`text-xl font-semibold ${s.status === "cancelled" ? "line-through text-muted" : ""}`}>{s.title}</div>
                <div className="text-muted">
                  {fmtDateTime(s.start)} to {fmtTime(s.end)}
                  {s.note && <> · “{s.note}”</>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <SectionTitle>Phone calendar</SectionTitle>
        <p className="mb-2 text-muted">Subscribe once and your shifts show up in Google Calendar or Apple Calendar automatically.</p>
        <div className="flex flex-col gap-2">
          <a href={icsUrl.replace(/^https?:/, "webcal:")} className="border-2 border-ink px-3 py-2 text-center font-bold uppercase hover:bg-ink hover:text-paper">
            Subscribe to my shifts
          </a>
          <a href={icsAllUrl.replace(/^https?:/, "webcal:")} className="border-2 border-muted px-3 py-2 text-center font-bold uppercase text-muted hover:border-ink hover:text-ink">
            Subscribe to everyone's shifts
          </a>
          <details className="text-sm text-muted">
            <summary className="cursor-pointer">Feed URLs, for Google Calendar on the web</summary>
            <code className="mt-1 block break-all">{icsUrl}</code>
            <code className="mt-1 block break-all">{icsAllUrl}</code>
            <p className="mt-1">Google Calendar → Other calendars → From URL. Keep these private, they are your access keys.</p>
          </details>
        </div>
      </section>

      {admin && (
        <section>
          <SectionTitle>Luma</SectionTitle>
          <Form method="post" className="flex items-center justify-between gap-3">
            <input type="hidden" name="intent" value="sync" />
            <span className="text-muted">Last sync: {admin.lastSync ? fmtDateTime(admin.lastSync) : "never"}</span>
            <Button type="submit" variant="secondary" disabled={busy} className="px-3 py-1 text-sm">
              Sync now
            </Button>
          </Form>
        </section>
      )}

      {admin && (
        <section>
          <SectionTitle>Who can sign in</SectionTitle>
          <ul className="mb-4">
            {admin.users.map((u) => (
              <li key={u.id} className={`flex items-center justify-between gap-2 border-b border-faint py-2 ${u.active ? "" : "opacity-50"}`}>
                <div className="min-w-0">
                  <div className="truncate text-xl font-semibold">{u.name ?? u.email}</div>
                  <div className="truncate text-sm text-muted">
                    {u.email} · {u.last_login_at ? "signed in" : "never signed in"}
                  </div>
                </div>
                {u.id !== me.id && (
                  <div className="flex shrink-0 gap-1">
                    <Form method="post">
                      <input type="hidden" name="intent" value="set_role" />
                      <input type="hidden" name="user_id" value={u.id} />
                      <input type="hidden" name="role" value={u.role === "admin" ? "staff" : "admin"} />
                      <Button type="submit" variant="ghost" className="px-2 py-1 text-xs" disabled={busy}>
                        {u.role === "admin" ? "Admin ✓" : "Staff"}
                      </Button>
                    </Form>
                    <Form method="post">
                      <input type="hidden" name="intent" value="toggle_active" />
                      <input type="hidden" name="user_id" value={u.id} />
                      <Button type="submit" variant="ghost" className="px-2 py-1 text-xs" disabled={busy}>
                        {u.active ? "Remove" : "Restore"}
                      </Button>
                    </Form>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Form method="post" className="flex flex-col gap-3 border-2 border-ink p-3">
            <input type="hidden" name="intent" value="add_user" />
            <div className="font-bold uppercase">Add someone</div>
            <Field label="Google email">
              <input type="email" name="email" required placeholder="name@gmail.com" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name (optional)">
                <input name="name" />
              </Field>
              <Field label="Role">
                <select name="role" defaultValue="staff">
                  <option value="staff">Staff</option>
                  <option value="admin">Admin</option>
                </select>
              </Field>
            </div>
            <Button type="submit" disabled={busy}>
              Add
            </Button>
          </Form>
        </section>
      )}
    </div>
  );
}
