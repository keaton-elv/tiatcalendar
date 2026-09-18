import { redirect } from "react-router";
import type { Route } from "./+types/event-edit";
import { EventForm } from "~/components/event-form";
import { userContext } from "~/context";
import { parseEventForm } from "~/lib/event-form.server";
import { getEvent, updateManualEvent } from "~/lib/events.server";
import { isoToZonedInput } from "~/lib/time";

export function meta() {
  return [{ title: "Edit event · tiat staff" }];
}

async function loadEditable(id: string, context: Route.LoaderArgs["context"]) {
  const user = context.get(userContext)!;
  const event = await getEvent(id);
  if (!event) throw new Response("Not found", { status: 404 });
  if (event.source !== "manual") throw new Response("Luma events are edited on Luma", { status: 400 });
  if (user.role !== "admin" && event.created_by !== user.id) throw new Response("Forbidden", { status: 403 });
  return event;
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const event = await loadEditable(params.id, context);
  const start = isoToZonedInput(event.start_at);
  const end = isoToZonedInput(event.end_at);
  return {
    id: event.id,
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
  const parsed = parseEventForm(await request.formData());
  if ("error" in parsed) return parsed;
  await updateManualEvent(event.id, parsed.input);
  throw redirect(`/events/${event.id}`);
}

export default function EditEvent({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div>
      <h1 className="mb-4 text-3xl font-bold uppercase">Edit event</h1>
      <EventForm values={loaderData.values} error={actionData?.error} submitLabel="Save" cancelTo={`/events/${loaderData.id}`} />
    </div>
  );
}
