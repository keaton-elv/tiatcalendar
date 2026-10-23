import { useState } from "react";
import { Form, Link, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/event";
import { AddToCalendar } from "~/components/add-to-calendar";
import { Button, Field, Notice, Pill, SectionTitle } from "~/components/ui";
import { userContext } from "~/context";
import { claim, deleteManualEvent, deleteSeriesFrom, getEvent, hideEvent, setNeeded, unclaim, unhideEvent } from "~/lib/events.server";
import { isGalleryHours } from "~/lib/gallery-hours.server";
import { fmtDateTime, fmtRange, fmtTime, isoToZonedInput, shiftIso, zonedInputToIso } from "~/lib/time";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData?.event ? `${loaderData.event.title} · staff.tiat` : "staff.tiat" }];
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const event = await getEvent(params.id);
  if (!event) throw new Response("Not found", { status: 404 });
  const user = context.get(userContext)!;
  return {
    event,
    me: { id: user.id, isAdmin: user.role === "admin" },
    canEdit: event.source === "manual" && !isGalleryHours(event) && (user.role === "admin" || event.created_by === user.id),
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
      if (event.status !== "active") return { error: event.source === "luma" ? "this event was cancelled on luma" : "this event was cancelled" };
      if (event.hidden) return { error: "this event is hidden" };
      const start = String(form.get("start") ?? "");
      const end = String(form.get("end") ?? "");
      let startIso: string | null;
      let endIso: string | null;
      try {
        startIso = start ? zonedInputToIso(start) : null;
        endIso = end ? zonedInputToIso(end) : null;
      } catch {
        return { error: "those times don't look right" };
      }
      if (startIso && endIso && endIso <= startIso) return { error: "leave has to be after arrive!" };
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
      const n = Number(form.get("needed"));
      if (!Number.isFinite(n)) return { error: "needed has to be a number" };
      await setNeeded(event.id, n);
      return { ok: true };
    }
    case "hide": {
      if (user.role !== "admin") throw new Response("Forbidden", { status: 403 });
      const scope = form.get("scope") === "title" ? "title" : "one";
      await hideEvent(event, scope, user.id);
      throw redirect(scope === "title" ? "/?hidden=title" : "/?hidden=one");
    }
    case "unhide": {
      if (user.role !== "admin") throw new Response("Forbidden", { status: 403 });
      await unhideEvent(event);
      return { ok: true };
    }
    case "delete": {
      const allowed = event.source === "manual" && !isGalleryHours(event) && (user.role === "admin" || event.created_by === user.id);
      if (!allowed) throw new Response("Forbidden", { status: 403 });
      if (form.get("scope") === "series") await deleteSeriesFrom(event);
      else await deleteManualEvent(event.id);
      throw redirect("/");
    }
    default:
      return { error: "unknown action" };
  }
}

export default function EventPage({ loaderData, actionData }: Route.ComponentProps) {
  const { event, me, canEdit } = loaderData;
  const nav = useNavigation();
  const busy = nav.state !== "idle";
  const [confirming, setConfirming] = useState<"one" | "series" | null>(null);
  const mine = event.staff.find((s) => s.user_id === me.id);
  const openSlots = Math.max(0, event.needed - event.staff.length);

  return (
    <article>
      <Link to="/" className="text-muted underline">
        ← week
      </Link>

      <header className="mt-3">
        {(event.source === "manual" || event.status === "cancelled" || event.hidden === 1) && (
          <div className="mb-1 flex flex-wrap items-center gap-2">
            {event.source === "manual" && <span className="tag">not on luma</span>}
            {event.status === "cancelled" && <span className="hl font-semibold">{event.source === "luma" ? "cancelled on luma" : "cancelled"}</span>}
            {event.hidden === 1 && <span className="tag">hidden</span>}
          </div>
        )}
        <h1 className={`break-words text-3xl font-semibold leading-tight ${event.status === "cancelled" ? "line-through" : ""}`}>{event.title}</h1>
        <p className="mt-1 text-xl">
          {fmtDateTime(event.start_at)} to {fmtTime(event.end_at)}
        </p>
        <div className="mt-2 flex flex-wrap gap-3">
          {event.url && (
            <a href={event.url} target="_blank" rel="noreferrer" className="underline">
              luma ↗
            </a>
          )}
          {canEdit && (
            <Link to={`/events/${event.id}/edit`} className="underline">
              edit
            </Link>
          )}
        </div>
      </header>

      <section className="mt-6">
        <SectionTitle right={<Pill needed={event.needed} claimed={event.staff.length} status={event.status} />}>scheduled</SectionTitle>

        {me.isAdmin && (
          <Form method="post" className="mb-3 flex items-center gap-2 text-muted">
            <input type="hidden" name="intent" value="needed" />
            <span>needed:</span>
            <input type="number" name="needed" min={1} max={20} defaultValue={event.needed} className="w-16 py-1 text-center" />
            <Button type="submit" variant="ghost" className="px-2 py-1 text-sm" disabled={busy}>
              set
            </Button>
          </Form>
        )}

        <ul>
          {event.staff.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-3 border-b border-faint py-2">
              <div>
                <div className="text-xl font-medium">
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
                    remove
                  </Button>
                </Form>
              )}
            </li>
          ))}
          {Array.from({ length: openSlots }).map((_, i) => (
            <li key={`open-${i}`} className="border-b border-dashed border-muted py-2 text-xl text-muted">
              open slot · could be you!
            </li>
          ))}
        </ul>
      </section>

      {(event.status === "cancelled" || event.hidden === 1) && mine && (
        <section className="mt-6">
          <Form method="post">
            <Button type="submit" name="intent" value="unclaim" variant="danger" disabled={busy}>
              remove me
            </Button>
          </Form>
        </section>
      )}

      {event.status === "active" && !event.hidden && (
        <section className="mt-6">
          <SectionTitle>{mine ? "your shift" : "sign up"}</SectionTitle>
          {mine && (
            <div className="mb-3">
              <AddToCalendar
                shift={{
                  id: mine.id,
                  title: event.title,
                  start: mine.start_at ?? event.start_at,
                  end: mine.end_at ?? event.end_at,
                  note: mine.note,
                  location: event.location,
                  eventUrl: event.url,
                }}
              />
            </div>
          )}
          {actionData && "error" in actionData && (
            <div className="mb-3">
              <Notice tone="error">{actionData.error}</Notice>
            </div>
          )}
          <Form method="post" className="flex flex-col gap-3">
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="arrive">
                <input type="datetime-local" name="start" defaultValue={isoToZonedInput(mine ? (mine.start_at ?? event.start_at) : shiftIso(event.start_at, -30))} required />
              </Field>
              <Field label="leave">
                <input type="datetime-local" name="end" defaultValue={isoToZonedInput(mine ? (mine.end_at ?? event.end_at) : shiftIso(event.end_at, 30))} required />
              </Field>
            </div>
            <Field label="note (optional)">
              <input type="text" name="note" defaultValue={mine?.note ?? ""} placeholder="i can open! / leaving at 9 / bringing snacks" maxLength={200} />
            </Field>
            <div className="flex gap-3">
              <Button type="submit" name="intent" value="claim" disabled={busy} className="flex-1">
                {mine ? "update" : openSlots === 0 ? "add me anyway +" : "sign me up!"}
              </Button>
              {mine && (
                <Button type="submit" name="intent" value="unclaim" variant="danger" disabled={busy}>
                  remove me
                </Button>
              )}
            </div>
          </Form>
        </section>
      )}

      {event.description && (
        <details className="mt-6">
          <summary className="cursor-pointer text-xl font-semibold">details</summary>
          <p className="mt-2 whitespace-pre-wrap text-muted">{event.description}</p>
        </details>
      )}

      {me.isAdmin && (
        <section className="mt-10 border-t border-faint pt-4">
          {event.hidden ? (
            <Form method="post" className="flex items-center gap-3">
              <input type="hidden" name="intent" value="unhide" />
              <span className="text-muted">hidden</span>
              <Button type="submit" variant="secondary" disabled={busy} className="px-3 py-1 text-sm">
                unhide
              </Button>
            </Form>
          ) : (
            <details>
              <summary className="cursor-pointer text-muted underline">hide this event</summary>
              <p className="mt-2 text-muted">events can be unhidden from the "me" page</p>
              <Form method="post" className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="intent" value="hide" />
                <Button type="submit" name="scope" value="one" variant="secondary" disabled={busy} className="px-3 py-1 text-sm">
                  just this one
                </Button>
                <Button type="submit" name="scope" value="title" variant="secondary" disabled={busy} className="px-3 py-1 text-sm">
                  every “{event.title}”
                </Button>
              </Form>
            </details>
          )}
        </section>
      )}

      {canEdit && (
        <section className="mt-6">
          {confirming ? (
            <Form method="post" className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="intent" value="delete" />
              <input type="hidden" name="scope" value={confirming} />
              <span className="mr-2">{confirming === "series" ? "delete this + later weeks?" : "delete this event?"}</span>
              <Button type="submit" variant="secondary" disabled={busy} className="px-3 py-1 text-sm">
                yes, delete
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirming(null)} className="px-3 py-1 text-sm">
                keep it
              </Button>
            </Form>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="danger" onClick={() => setConfirming("one")}>
                delete event
              </Button>
              {event.series_id && (
                <Button type="button" variant="danger" onClick={() => setConfirming("series")}>
                  delete this + later weeks
                </Button>
              )}
            </div>
          )}
        </section>
      )}
    </article>
  );
}
