import type { ManualEventInput } from "./events.server";
import { zonedInputToIso } from "./time";

/** Parses the shared new/edit event form. Returns an error string or the parsed input. */
export function parseEventForm(form: FormData): { error: string } | { input: ManualEventInput } {
  const title = String(form.get("title") ?? "").trim();
  const date = String(form.get("date") ?? "");
  const start = String(form.get("start") ?? "");
  const end = String(form.get("end") ?? "");
  const needed = Number(form.get("needed") ?? 1);
  if (!title) return { error: "Title is required." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) {
    return { error: "Date, start and end are required." };
  }
  const start_at = zonedInputToIso(`${date}T${start}`);
  let end_at = zonedInputToIso(`${date}T${end}`);
  if (end_at <= start_at) end_at = new Date(Date.parse(end_at) + 86_400_000).toISOString(); // past midnight
  return {
    input: {
      title,
      description: String(form.get("description") ?? "").trim() || null,
      location: String(form.get("location") ?? "").trim() || null,
      start_at,
      end_at,
      needed: Number.isFinite(needed) ? Math.max(1, Math.min(20, Math.floor(needed))) : 1,
    },
  };
}
