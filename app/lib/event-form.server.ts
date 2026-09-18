import type { ManualEventInput } from "./events.server";
import { zonedInputToIso } from "./time";

function nextDay(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** Parses the shared new/edit event form. Returns an error string or the parsed input. */
export function parseEventForm(form: FormData): { error: string } | { input: ManualEventInput } {
  const title = String(form.get("title") ?? "").trim();
  const date = String(form.get("date") ?? "");
  const start = String(form.get("start") ?? "");
  const end = String(form.get("end") ?? "");
  const needed = Number(form.get("needed") ?? 1);
  if (!title) return { error: "needs a title!" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) {
    return { error: "date, start and end are all required" };
  }
  const start_at = zonedInputToIso(`${date}T${start}`);
  let end_at = zonedInputToIso(`${date}T${end}`);
  if (end_at <= start_at) end_at = zonedInputToIso(`${nextDay(date)}T${end}`); // past midnight, DST-safe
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
