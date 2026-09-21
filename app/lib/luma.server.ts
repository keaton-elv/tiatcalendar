import { env } from "cloudflare:workers";
import { db, getMeta, newId, nowIso, setMeta } from "./db.server";
import { TZ, zonedInputToIso } from "./time";

export type IcsEvent = {
  uid: string;
  title: string;
  description: string | null;
  url: string | null;
  location: string | null;
  start: string; // UTC ISO
  end: string;
  cancelled: boolean;
};

// ---- Minimal iCalendar parser (RFC 5545 subset that Luma emits) ----

function unfold(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n");
}

function unescapeText(v: string): string {
  // single pass, so an escaped backslash followed by "n" is not mistaken for a newline
  return v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

function parseLine(line: string): { name: string; params: Record<string, string>; value: string } | null {
  const idx = line.indexOf(":");
  if (idx < 0) return null;
  const head = line.slice(0, idx);
  const value = line.slice(idx + 1);
  const [name, ...paramParts] = head.split(";");
  const params: Record<string, string> = {};
  for (const p of paramParts) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value };
}

/** DTSTART/DTEND value → UTC ISO. Handles Z, TZID=..., and VALUE=DATE (all-day). */
export function icsDateToIso(value: string, params: Record<string, string>): string {
  if (params.VALUE === "DATE" || /^\d{8}$/.test(value)) {
    return zonedInputToIso(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T00:00`);
  }
  const m = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/);
  if (!m) throw new Error(`Bad ICS date: ${value}`);
  const local = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}`;
  if (m[7] === "Z") return new Date(local + "Z").toISOString();
  try {
    return zonedInputToIso(local, params.TZID || TZ);
  } catch {
    return zonedInputToIso(local, TZ); // unknown TZID: assume gallery time rather than dropping the event
  }
}

export function parseIcs(text: string): IcsEvent[] {
  const events: IcsEvent[] = [];
  let cur: Record<string, { params: Record<string, string>; value: string }> | null = null;

  for (const raw of unfold(text)) {
    if (raw === "BEGIN:VEVENT") {
      cur = {};
      continue;
    }
    if (raw === "END:VEVENT") {
      if (cur?.UID && cur.DTSTART && cur.SUMMARY) {
        const start = icsDateToIso(cur.DTSTART.value, cur.DTSTART.params);
        const end = cur.DTEND ? icsDateToIso(cur.DTEND.value, cur.DTEND.params) : new Date(Date.parse(start) + 3_600_000).toISOString();
        const description = cur.DESCRIPTION ? unescapeText(cur.DESCRIPTION.value) : null;
        const locationRaw = cur.LOCATION ? unescapeText(cur.LOCATION.value) : null;
        const urlFromDesc = description?.match(/https?:\/\/(?:www\.)?(?:lu\.ma|luma\.com)\/\S+/)?.[0] ?? null;
        const url = [cur.URL?.value, urlFromDesc, locationRaw].find((u) => u && /^https?:\/\//i.test(u)) ?? null;
        events.push({
          uid: cur.UID.value,
          title: unescapeText(cur.SUMMARY.value).trim(),
          description: cleanDescription(description),
          url,
          location: locationRaw && !locationRaw.startsWith("http") ? locationRaw : null,
          start,
          end,
          cancelled: cur.STATUS?.value.toUpperCase() === "CANCELLED",
        });
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const parsed = parseLine(raw);
    if (parsed) cur[parsed.name] = { params: parsed.params, value: parsed.value };
  }
  return events;
}

/** Drops Luma's boilerplate "Get up-to-date information at: <url>" and "Address: check event page" lines. */
function cleanDescription(d: string | null): string | null {
  if (!d) return null;
  const cleaned = d
    .split("\n")
    .filter((l) => !/^get up-to-date information at:/i.test(l.trim()))
    .join("\n")
    .replace(/^\s*address:\s*\n\s*check event page for more details\.?\s*/im, "")
    .trim();
  return cleaned || null;
}

// ---- Sync ----

const KEEP_PAST_DAYS = 60;

export async function syncLuma(): Promise<{ upserted: number; cancelled: number; total: number }> {
  const res = await fetch(env.LUMA_ICS_URL, { headers: { "User-Agent": "tiat-staff/1.0" } });
  if (!res.ok) throw new Error(`Luma feed returned ${res.status}`);
  const text = await res.text();
  const all = parseIcs(text);
  // A truncated or empty feed must not cancel every upcoming event.
  if (all.length === 0 || !text.includes("END:VCALENDAR")) throw new Error("Luma feed looks empty or truncated; leaving the database untouched");

  const cutoff = new Date(Date.now() - KEEP_PAST_DAYS * 86_400_000).toISOString();
  const recent = all.filter((e) => e.end >= cutoff);
  const ts = nowIso();

  const stmt = db().prepare(
    `INSERT INTO events (id, source, external_uid, title, description, url, location, start_at, end_at, needed, status, created_at, updated_at)
     VALUES (?1, 'luma', ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10, ?10)
     ON CONFLICT(external_uid) DO UPDATE SET
       title = excluded.title, description = excluded.description, url = excluded.url, location = excluded.location,
       start_at = excluded.start_at, end_at = excluded.end_at, status = excluded.status, updated_at = excluded.updated_at
     WHERE title IS NOT excluded.title OR description IS NOT excluded.description OR url IS NOT excluded.url
        OR location IS NOT excluded.location OR start_at IS NOT excluded.start_at OR end_at IS NOT excluded.end_at
        OR status IS NOT excluded.status`,
  );
  // Only rows that actually change are written, which keeps D1's daily write quota untouched.
  const batch = recent.map((e) =>
    stmt.bind(newId(), e.uid, e.title, e.description, e.url, e.location, e.start, e.end, e.cancelled ? "cancelled" : "active", ts),
  );
  let upserted = 0;
  for (let i = 0; i < batch.length; i += 50) {
    const results = await db().batch(batch.slice(i, i + 50));
    for (const r of results) upserted += r.meta.changes ?? 0;
  }

  // Future Luma events no longer in the feed were deleted on Luma: mark cancelled so claims are not lost silently.
  const seen = new Set(all.map((e) => e.uid));
  const future = await db()
    .prepare("SELECT id, external_uid FROM events WHERE source = 'luma' AND status = 'active' AND start_at > ?1")
    .bind(ts)
    .all<{ id: string; external_uid: string }>();
  const gone = future.results.filter((r) => !seen.has(r.external_uid));
  if (gone.length) {
    const cancel = db().prepare("UPDATE events SET status = 'cancelled', updated_at = ?1 WHERE id = ?2");
    await db().batch(gone.map((r) => cancel.bind(ts, r.id)));
  }

  // Events whose title an admin chose to hide stay hidden as Luma adds new dates.
  await db()
    .prepare("UPDATE events SET hidden = 1 WHERE source = 'luma' AND hidden = 0 AND lower(trim(title)) IN (SELECT title FROM hidden_titles)")
    .run();

  await setMeta("luma_last_sync", ts);
  return { upserted, cancelled: gone.length, total: recent.length };
}

export async function lastLumaSync(): Promise<string | null> {
  return getMeta("luma_last_sync");
}

/** Sync inline if the feed is stale. Errors are swallowed so a Luma outage never breaks the page. */
export async function syncLumaIfStale(maxAgeMs = 15 * 60_000): Promise<void> {
  try {
    const last = await lastLumaSync();
    if (last && Date.now() - Date.parse(last) < maxAgeMs) return;
    await syncLuma();
  } catch (err) {
    console.error("Luma sync failed", err);
  }
}
