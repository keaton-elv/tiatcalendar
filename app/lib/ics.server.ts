import { icsStamp as stamp } from "./calendar-links";
import { db, type Event, type User } from "./db.server";
import { listShifts, type MyShift, type Staffer } from "./events.server";

/** Resolves a feed token to its (active) user, or 404s. Tokens are per-user secrets. */
export async function userByIcsToken(token: string): Promise<User> {
  const user = await db().prepare("SELECT * FROM users WHERE ics_token = ?1 AND active = 1").bind(token).first<User>();
  if (!user) throw new Response("Not found", { status: 404 });
  return user;
}

/** One assignment with its event, for a single-shift download. */
export async function getShift(assignmentId: string): Promise<MyShift | null> {
  const row = await db()
    .prepare(
      `SELECT a.id, a.event_id, a.user_id, COALESCE(u.name, u.email) AS name, u.email, a.start_at, a.end_at, a.note
       FROM assignments a JOIN users u ON u.id = a.user_id WHERE a.id = ?1`,
    )
    .bind(assignmentId)
    .first<Staffer & { event_id: string }>();
  if (!row) return null;
  const event = await db().prepare("SELECT * FROM events WHERE id = ?1").bind(row.event_id).first<Event>();
  return event ? { ...row, event } : null;
}

/** A downloadable .ics with just one shift; tapping it on a phone opens the native "add to calendar" sheet. */
export function shiftDownload(request: Request, shift: MyShift): Response {
  const body = shiftsToIcs([shift], "tiat shift", true, new URL(request.url).origin);
  const filename = `tiat-${shift.event.title.replace(/[^\w]+/g, "-").toLowerCase().slice(0, 40)}.ics`;
  return new Response(body, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"` },
  });
}

/** Builds the HTTP response for a feed of the last 90 days onward. */
export async function icsResponse(request: Request, opts: { userId?: string; calName: string; personal: boolean }): Promise<Response> {
  const shifts = await listShifts({ userId: opts.userId, fromIso: new Date(Date.now() - 90 * 86_400_000).toISOString() });
  const body = shiftsToIcs(shifts, opts.calName, opts.personal, new URL(request.url).origin);
  return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300" } });
}

function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

const enc = new TextEncoder();

/** RFC 5545 folding: at most 75 octets per line, split between code points, continuation lines start with a space. */
function fold(line: string): string {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > 75) {
      out.push(cur);
      cur = " ";
      bytes = 1;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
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
