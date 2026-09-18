import { Form, Link, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/event";
import { Button, Field, LinkButton, Pill, SectionTitle } from "~/components/ui";
import { userContext } from "~/context";
import { claim, deleteManualEvent, getEvent, setNeeded, unclaim } from "~/lib/events.server";
import { db } from "~/lib/db.server";
import { fmtDateTime, fmtRange, isoToZonedInput, zonedInputToIso } from "~/lib/time";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData?.event ? `${loaderData.event.title} · tiat staff` : "tiat staff" }];
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const event = await getEvent(params.id);
  if (!event) throw new Response("Not found", { status: 404 });
  const user = context.get(userContext)!;
  return {
    event,
    me: { id: user.id, isAdmin: user.role === "admin" },
    canEdit: event.source === "manual" && (user.role === "admin" || event.created_by === user.id),
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const user = context.get(userContext)!;
  const event = await getEvent(params.id);
  if (!event) throw new Response("Not found", { status: 404 });
  const form = await request.formData();
  const intent = String(form.get("intent"));

  switch (intent) {
    case "claim": {
      const start = String(form.get("start") ?? "");
      const end = String(form.get("end") ?? "");
      const startIso = start ? zonedInputToIso(start) : null;
      const endIso = end ? zonedInputToIso(end) : null;
      if (startIso && endIso && endIso <= startIso) return { error: "End must be after start." };
      await claim(event.id, user.id, {
        start_at: startIso === event.start_at ? null : startIso,
        end_at: endIso === event.end_at ? null : endIso,
        note: String(form.get("note") ?? "").trim() || null,
      });
      return { ok: true };
    }
    case "unclaim":
      await unclaim(event.id, user.id);
      return { ok: true };
    case "remove": {
      if (user.role !== "admin") throw new Response("Forbidden", { status: 403 });
      await unclaim(event.id, String(form.get("user_id")));
      return { ok: true };
    }
    case "needed": {
      if (user.role !== "admin") throw new Response("Forbidden", { status: 403 });
      await setNeeded(event.id, Number(form.get("needed")));
      return { ok: true };
    }
    case "delete": {
      const allowed = event.source === "manual" && (user.role === "admin" || event.created_by === user.id);
      if (!allowed) throw new Response("Forbidden", { status: 403 });
      await deleteManualEvent(event.id);
      throw redirect("/");
    }
    case "uncancel": {
      if (user.role !== "admin") throw new Response("Forbidden", { status: 403 });
      await db().prepare("UPDATE events SET status = 'active' WHERE id = ?1").bind(event.id).run();
      return { ok: true };
    }
    default:
      return { error: "Unknown action." };
  }
}

export default function EventPage({ loaderData, actionData }: Route.ComponentProps) {
  const { event, me, canEdit } = loaderData;
  const nav = useNavigation();
  const busy = nav.state !== "idle";
  const mine = event.staff.find((s) => s.user_id === me.id);
  const openSlots = Math.max(0, event.needed - event.staff.length);

  return (
    <article>
      <Link to="/" className="text-muted underline">
        ← Week
      </Link>

      <header className="mt-3">
        <div className="flex flex-wrap items-center gap-2 text-sm uppercase tracking-wide text-muted">
          <span>{event.source === "luma" ? "Luma" : "Manual"}</span>
          {event.status === "cancelled" && <span className="hl font-bold">Cancelled on Luma</span>}
        </div>
        <h1 className={`break-words text-3xl font-bold leading-tight ${event.status === "cancelled" ? "line-through" : ""}`}>{event.title}</h1>
        <p className="mt-1 text-xl">
          {fmtDateTime(event.start_at)} <span className="text-muted">to {fmtRange(event.start_at, event.end_at).split("–")[1]}</span>
        </p>
        {event.location && <p className="text-muted">{event.location}</p>}
        <div className="mt-2 flex flex-wrap gap-3">
          {event.url && (
            <a href={event.url} target="_blank" rel="noreferrer" className="underline">
              Open on Luma ↗
            </a>
          )}
          {canEdit && (
            <Link to={`/events/${event.id}/edit`} className="underline">
              Edit
            </Link>
          )}
        </div>
      </header>

      <section className="mt-6">
        <SectionTitle right={<Pill needed={event.needed} claimed={event.staff.length} status={event.status} />}>Staffing</SectionTitle>

        {me.isAdmin && (
          <Form method="post" className="mb-3 flex items-center gap-2 text-muted">
            <input type="hidden" name="intent" value="needed" />
            <span>Needed:</span>
            <input type="number" name="needed" min={1} max={20} defaultValue={event.needed} className="w-16 py-1 text-center" />
            <Button type="submit" variant="ghost" className="border-muted px-2 py-1 text-sm" disabled={busy}>
              Set
            </Button>
          </Form>
        )}

        <ul>
          {event.staff.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-3 border-b border-faint py-2">
              <div>
                <div className="text-xl font-semibold">
                  {s.name} {s.user_id === me.id && <span className="text-sm font-normal text-muted">(you)</span>}
                </div>
                {(s.start_at || s.end_at) && (
                  <div className="text-muted">{fmtRange(s.start_at ?? event.start_at, s.end_at ?? event.end_at)}</div>
                )}
                {s.note && <div className="text-muted">“{s.note}”</div>}
              </div>
              {me.isAdmin && s.user_id !== me.id && (
                <Form method="post">
                  <input type="hidden" name="intent" value="remove" />
                  <input type="hidden" name="user_id" value={s.user_id} />
                  <Button type="submit" variant="ghost" className="px-2 py-1 text-sm" disabled={busy}>
                    Remove
                  </Button>
                </Form>
              )}
            </li>
          ))}
          {Array.from({ length: openSlots }).map((_, i) => (
            <li key={`open-${i}`} className="border-b border-dashed border-muted py-2 text-xl text-muted">
              Open slot
            </li>
          ))}
        </ul>
      </section>

      {event.status === "active" && (
        <section className="mt-6">
          <SectionTitle>{mine ? "Your shift" : "I'll be there"}</SectionTitle>
          {actionData && "error" in actionData && <p className="mb-2 font-bold">{actionData.error}</p>}
          <Form method="post" className="flex flex-col gap-3">
            <input type="hidden" name="intent" value="claim" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Arrive">
                <input type="datetime-local" name="start" defaultValue={isoToZonedInput(mine?.start_at ?? event.start_at)} required />
              </Field>
              <Field label="Leave">
                <input type="datetime-local" name="end" defaultValue={isoToZonedInput(mine?.end_at ?? event.end_at)} required />
              </Field>
            </div>
            <Field label="Note (optional)">
              <input type="text" name="note" defaultValue={mine?.note ?? ""} placeholder="e.g. can open, leaving early" maxLength={200} />
            </Field>
            <div className="flex gap-3">
              <Button type="submit" disabled={busy} className="flex-1">
                {mine ? "Update" : openSlots === 0 ? "Add me anyway" : "Claim slot"}
              </Button>
              {mine && (
                <Button type="submit" name="intent" value="unclaim" variant="danger" disabled={busy}>
                  Remove me
                </Button>
              )}
            </div>
          </Form>
        </section>
      )}

      {event.description && (
        <details className="mt-6">
          <summary className="cursor-pointer text-xl font-bold uppercase tracking-wide">Details</summary>
          <p className="mt-2 whitespace-pre-wrap text-muted">{event.description}</p>
        </details>
      )}

      {(canEdit || (me.isAdmin && event.status === "cancelled")) && (
        <section className="mt-10 flex gap-3 border-t border-faint pt-4">
          {canEdit && (
            <Form method="post" onSubmit={(e) => !confirm("Delete this event?") && e.preventDefault()}>
              <input type="hidden" name="intent" value="delete" />
              <Button type="submit" variant="danger" disabled={busy}>
                Delete event
              </Button>
            </Form>
          )}
          {me.isAdmin && event.status === "cancelled" && (
            <Form method="post">
              <input type="hidden" name="intent" value="uncancel" />
              <Button type="submit" variant="secondary" disabled={busy}>
                Mark active
              </Button>
            </Form>
          )}
          <LinkButton to="/" variant="ghost">
            Back
          </LinkButton>
        </section>
      )}
    </article>
  );
}
