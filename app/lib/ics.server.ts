import type { MyShift } from "./events.server";

function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function stamp(iso: string): string {
  return iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 73) {
    out.push(rest.slice(0, 73));
    rest = " " + rest.slice(73);
  }
  out.push(rest);
  return out.join("\r\n");
}

/** Builds an iCalendar feed of shifts. `personal` omits the staffer's name from titles. */
export function shiftsToIcs(shifts: MyShift[], calName: string, personal: boolean, origin: string): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//tiat//staff//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(calName)}`,
    "X-PUBLISHED-TTL:PT15M",
  ];
  const now = stamp(new Date().toISOString());
  for (const s of shifts) {
    const start = s.start_at ?? s.event.start_at;
    const end = s.end_at ?? s.event.end_at;
    const title = personal ? s.event.title : `${s.name}: ${s.event.title}`;
    const desc = [s.note, s.event.url, `${origin}/events/${s.event.id}`].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${s.id}@tiat-staff`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${esc(s.event.status === "cancelled" ? `CANCELLED: ${title}` : title)}`,
      `DESCRIPTION:${esc(desc)}`,
      `URL:${origin}/events/${s.event.id}`,
      ...(s.event.location ? [`LOCATION:${esc(s.event.location)}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
