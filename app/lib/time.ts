// Shared by server and client. All storage is UTC ISO strings; all display is gallery-local.
export const TZ = "America/Los_Angeles";

const partsFmts = new Map<string, Intl.DateTimeFormat>();

function partsFmt(tz: string): Intl.DateTimeFormat {
  let fmt = partsFmts.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsFmts.set(tz, fmt);
  }
  return fmt;
}

function zonedParts(d: Date, tz = TZ) {
  const out: Record<string, number> = {};
  for (const p of partsFmt(tz).formatToParts(d)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  if (out.hour === 24) out.hour = 0;
  return out as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Offset of `tz` from UTC at instant `d`, in ms (positive east of UTC). */
export function tzOffsetMs(d: Date, tz = TZ): number {
  const p = zonedParts(d, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** "2026-09-20T19:00" wall-clock in `tz` → UTC ISO string. */
export function zonedInputToIso(input: string, tz = TZ): string {
  const m = input.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) throw new Error(`Bad datetime input: ${input}`);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  let utc = guess - tzOffsetMs(new Date(guess), tz);
  utc = guess - tzOffsetMs(new Date(utc), tz); // second pass handles DST edges
  return new Date(utc).toISOString();
}

/** UTC ISO → "YYYY-MM-DDTHH:mm" wall-clock in TZ, for datetime-local inputs. */
export function isoToZonedInput(iso: string): string {
  const p = zonedParts(new Date(iso));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** "YYYY-MM-DD" in TZ, used for grouping by day. */
export function dayKey(iso: string | Date): string {
  return isoToZonedInput(typeof iso === "string" ? iso : iso.toISOString()).slice(0, 10);
}

export function todayKey(): string {
  return dayKey(new Date());
}

const headingFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "short", day: "numeric" });

/** "friday sep 18" for a YYYY-MM-DD day key. */
export function fmtDayHeading(key: string): string {
  const noon = new Date(zonedInputToIso(`${key}T12:00`));
  return headingFmt.format(noon).replace(",", "").toLowerCase();
}

export function fmtTime(iso: string): string {
  const p = zonedParts(new Date(iso));
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const ampm = p.hour < 12 ? "am" : "pm";
  return p.minute === 0 ? `${h12}${ampm}` : `${h12}:${String(p.minute).padStart(2, "0")}${ampm}`;
}

export function fmtRange(startIso: string, endIso: string): string {
  return `${fmtTime(startIso)}–${fmtTime(endIso)}`;
}

export function fmtDateTime(iso: string): string {
  return `${fmtDayHeading(dayKey(iso))}, ${fmtTime(iso)}`;
}

/** ISO shifted by whole days on the gallery's wall clock, so 7pm stays 7pm across DST changes. */
export function addDaysLocal(iso: string, days: number): string {
  const local = isoToZonedInput(iso);
  const [y, m, d] = local.slice(0, 10).split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  return zonedInputToIso(`${date}T${local.slice(11, 16)}`);
}

/** ISO shifted by a number of minutes. */
export function shiftIso(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

/** A YYYY-MM-DD day key moved by whole calendar days. */
export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 0 (sunday) to 6 (saturday) for a YYYY-MM-DD day key. */
export function weekdayOfKey(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** "9/3/2026" for a YYYY-MM-DD day key. */
export function fmtShortDate(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${m}/${d}/${y}`;
}

const weekdayFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long" });

/** "Thursday, 9/3" for a YYYY-MM-DD day key, as it reads on a time sheet. */
export function fmtSheetDay(key: string): string {
  const [, m, d] = key.split("-").map(Number);
  return `${weekdayFmt.format(new Date(zonedInputToIso(`${key}T12:00`)))}, ${m}/${d}`;
}
