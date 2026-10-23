import { redirect } from "react-router";
import type { Route } from "./+types/event-edit";
import { EventForm } from "~/components/event-form";
import { userContext } from "~/context";
import { parseEventForm } from "~/lib/event-form.server";
import { getEvent, updateManualEvent, updateSeriesFrom } from "~/lib/events.server";
import { isGalleryHours } from "~/lib/gallery-hours.server";
import { isoToZonedInput } from "~/lib/time";

export function meta() {
  return [{ title: "edit event · staff.tiat" }];
}

async function loadEditable(id: string, context: Route.LoaderArgs["context"]) {
  const user = context.get(userContext)!;
  const event = await getEvent(id);
  if (!event) throw new Response("Not found", { status: 404 });
  if (event.source !== "manual") throw new Response("Luma events are edited on Luma", { status: 400 });
  if (isGalleryHours(event)) throw new Response("Gallery hours are set in app/lib/gallery-hours.server.ts", { status: 400 });
  if (user.role !== "admin" && event.created_by !== user.id) throw new Response("Forbidden", { status: 403 });
  return event;
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const event = await loadEditable(params.id, context);
  const start = isoToZonedInput(event.start_at);
  const end = isoToZonedInput(event.end_at);
  return {
    id: event.id,
    inSeries: Boolean(event.series_id),
    values: {
      title: event.title,
      date: start.slice(0, 10),
      start: start.slice(11, 16),
      end: end.slice(11, 16),
      needed: event.needed,
      location: event.location ?? "",
      description: event.description ?? "",
    },
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const event = await loadEditable(params.id, context);
  const form = await request.formData();
  const parsed = parseEventForm(form);
  if ("error" in parsed) return parsed;
  if (form.get("scope") === "series") await updateSeriesFrom(event, parsed.input);
  else await updateManualEvent(event.id, parsed.input);
  throw redirect(`/events/${event.id}`);
}

export default function EditEvent({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div>
      <h1 className="mb-4 text-3xl font-semibold">edit event</h1>
      <EventForm values={loaderData.values} error={actionData?.error} submitLabel="save" cancelTo={`/events/${loaderData.id}`} inSeries={loaderData.inSeries} />
    </div>
  );
}
