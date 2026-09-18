import { googleEventUrl } from "~/lib/calendar-links";

export type CalendarShift = {
  id: string;
  title: string;
  start: string;
  end: string;
  note?: string | null;
  location?: string | null;
  eventUrl?: string | null;
};

const btn = "rounded-md border border-ink px-2 py-0.5 text-sm font-semibold hover:bg-ink hover:text-paper";

/** "add to calendar: google · apple" for one shift. Google opens a prefilled event; apple downloads a one-event .ics. */
export function AddToCalendar({ shift }: { shift: CalendarShift }) {
  const details = [shift.note, shift.eventUrl].filter(Boolean).join("\n");
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm text-muted">
      <span>add to calendar:</span>
      <a href={googleEventUrl({ title: shift.title, start: shift.start, end: shift.end, details, location: shift.location })} target="_blank" rel="noreferrer" className={btn}>
        google
      </a>
      <a href={`/shifts/${shift.id}.ics`} className={btn}>
        apple
      </a>
    </span>
  );
}
