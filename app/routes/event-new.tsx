import { redirect } from "react-router";
import type { Route } from "./+types/event-new";
import { EventForm } from "~/components/event-form";
import { userContext } from "~/context";
import { parseEventForm } from "~/lib/event-form.server";
import { createManualEvent } from "~/lib/events.server";
import { todayKey } from "~/lib/time";

export function meta() {
  return [{ title: "New event · tiat staff" }];
}

export function loader() {
  return { today: todayKey() };
}

export async function action({ request, context }: Route.ActionArgs) {
  const user = context.get(userContext)!;
  const parsed = parseEventForm(await request.formData());
  if ("error" in parsed) return parsed;
  const id = await createManualEvent(parsed.input, user.id);
  throw redirect(`/events/${id}`);
}

export default function NewEvent({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div>
      <h1 className="mb-1 text-3xl font-bold uppercase">New event</h1>
      <p className="mb-4 text-muted">For anything not on Luma: installs, private viewings, cleanup days.</p>
      <EventForm
        values={{ title: "", date: loaderData.today, start: "18:00", end: "21:00", needed: 1, location: "", description: "" }}
        error={actionData?.error}
        submitLabel="Create"
        cancelTo="/"
      />
    </div>
  );
}
