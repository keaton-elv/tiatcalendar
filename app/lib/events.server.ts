import { db, newId, nowIso, type Event } from "./db.server";
import { addDaysLocal, isoToZonedInput, zonedInputToIso } from "./time";

export type Staffer = {
  id: string; // assignment id
  user_id: string;
  name: string;
  email: string;
  start_at: string | null;
  end_at: string | null;
  note: string | null;
};

export type EventWithStaff = Event & { staff: Staffer[] };

const STAFF_SQL = `
  SELECT a.id, a.event_id, a.user_id, COALESCE(u.name, u.email) AS name, u.email, a.start_at, a.end_at, a.note
  FROM assignments a JOIN users u ON u.id = a.user_id`;

async function attachStaff(events: Event[]): Promise<EventWithStaff[]> {
  if (events.length === 0) return [];
  const byId = new Map<string, EventWithStaff>(events.map((e) => [e.id, { ...e, staff: [] }]));
  // D1 caps bound params; chunk the IN list.
  for (let i = 0; i < events.length; i += 80) {
    const chunk = events.slice(i, i + 80);
    const placeholders = chunk.map((_, j) => `?${j + 1}`).join(",");
    const rows = await db()
      .prepare(`${STAFF_SQL} WHERE a.event_id IN (${placeholders}) ORDER BY a.created_at`)
      .bind(...chunk.map((e) => e.id))
      .all<Staffer & { event_id: string }>();
    for (const r of rows.results) byId.get(r.event_id)?.staff.push(r);
  }
  return [...byId.values()];
}

/** Active events overlapping [from, to), plus cancelled ones that still have someone booked. */
export async function listEvents(fromIso: string, toIso: string): Promise<EventWithStaff[]> {
  const rows = await db()
    .prepare(
      `SELECT e.* FROM events e
       WHERE e.end_at >= ?1 AND e.start_at < ?2 AND e.hidden = 0
         AND (e.status = 'active' OR EXISTS (SELECT 1 FROM assignments a WHERE a.event_id = e.id))
       ORDER BY e.start_at, e.title`,
    )
    .bind(fromIso, toIso)
    .all<Event>();
  return attachStaff(rows.results);
}

export async function getEvent(id: string): Promise<EventWithStaff | null> {
  const row = await db().prepare("SELECT * FROM events WHERE id = ?1").bind(id).first<Event>();
  if (!row) return null;
  return (await attachStaff([row]))[0];
}

export async function claim(eventId: string, userId: string, input: { start_at: string | null; end_at: string | null; note: string | null }) {
  await db()
    .prepare(
      `INSERT INTO assignments (id, event_id, user_id, start_at, end_at, note, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(event_id, user_id) DO UPDATE SET start_at = excluded.start_at, end_at = excluded.end_at, note = excluded.note`,
    )
    .bind(newId(), eventId, userId, input.start_at, input.end_at, input.note, nowIso())
    .run();
}

export async function unclaim(eventId: string, userId: string) {
  await db().prepare("DELETE FROM assignments WHERE event_id = ?1 AND user_id = ?2").bind(eventId, userId).run();
}

export async function setNeeded(eventId: string, needed: number) {
  const n = Number.isFinite(needed) ? Math.max(1, Math.min(20, Math.floor(needed))) : 1;
  await db().prepare("UPDATE events SET needed = ?1, updated_at = ?2 WHERE id = ?3").bind(n, nowIso(), eventId).run();
}

export type ManualEventInput = {
  title: string;
  description: string | null;
  location: string | null;
  start_at: string;
  end_at: string;
  needed: number;
};

/** Creates the event, plus one copy per following week when `weeks` > 1. Returns the first event's id. */
export async function createManualEvent(input: ManualEventInput, createdBy: string, weeks = 1): Promise<string> {
  const count = Math.max(1, Math.min(52, Math.floor(weeks)));
  const seriesId = count > 1 ? newId() : null;
  const ts = nowIso();
  const stmt = db().prepare(
    `INSERT INTO events (id, source, external_uid, title, description, url, location, start_at, end_at, needed, status, series_id, created_by, created_at, updated_at)
     VALUES (?1, 'manual', NULL, ?2, ?3, NULL, ?4, ?5, ?6, ?7, 'active', ?8, ?9, ?10, ?10)`,
  );
  const ids: string[] = [];
  const batch = Array.from({ length: count }, (_, i) => {
    const id = newId();
    ids.push(id);
    return stmt.bind(
      id,
      input.title,
      input.description,
      input.location,
      addDaysLocal(input.start_at, 7 * i),
      addDaysLocal(input.end_at, 7 * i),
      Math.max(1, input.needed),
      seriesId,
      createdBy,
      ts,
    );
  });
  await db().batch(batch);
  return ids[0];
}

/**
 * Applies an edit to this event and every later one in its series. Later weeks keep their
 * own dates, shifted by however many days this one moved, and take the new times of day.
 */
export async function updateSeriesFrom(event: Event, input: ManualEventInput) {
  if (!event.series_id) return updateManualEvent(event.id, input);
  const later = await db()
    .prepare("SELECT * FROM events WHERE source = 'manual' AND series_id = ?1 AND start_at >= ?2")
    .bind(event.series_id, event.start_at)
    .all<Event>();

  const oldStart = isoToZonedInput(event.start_at);
  const newStart = isoToZonedInput(input.start_at);
  const newEnd = isoToZonedInput(input.end_at);
  const dayShift = Math.round((Date.parse(newStart.slice(0, 10)) - Date.parse(oldStart.slice(0, 10))) / 86_400_000);
  const overnight = newEnd.slice(0, 10) > newStart.slice(0, 10);
  const ts = nowIso();

  const stmt = db().prepare(
    `UPDATE events SET title = ?1, description = ?2, location = ?3, start_at = ?4, end_at = ?5, needed = ?6, updated_at = ?7
     WHERE id = ?8 AND source = 'manual'`,
  );
  await db().batch(
    later.results.map((e) => {
      const date = isoToZonedInput(addDaysLocal(e.start_at, dayShift)).slice(0, 10); // local date, not UTC
      const startIso = zonedInputToIso(`${date}T${newStart.slice(11, 16)}`);
      const endDate = overnight ? isoToZonedInput(addDaysLocal(startIso, 1)).slice(0, 10) : date;
      const endIso = zonedInputToIso(`${endDate}T${newEnd.slice(11, 16)}`);
      return stmt.bind(input.title, input.description, input.location, startIso, endIso, Math.max(1, input.needed), ts, e.id);
    }),
  );
}

/** Deletes this manual event and every later one in its series. */
export async function deleteSeriesFrom(event: Event) {
  if (!event.series_id) return deleteManualEvent(event.id);
  await db()
    .prepare("DELETE FROM events WHERE source = 'manual' AND series_id = ?1 AND start_at >= ?2")
    .bind(event.series_id, event.start_at)
    .run();
}

export async function updateManualEvent(id: string, input: ManualEventInput) {
  await db()
    .prepare(
      `UPDATE events SET title = ?1, description = ?2, location = ?3, start_at = ?4, end_at = ?5, needed = ?6, updated_at = ?7
       WHERE id = ?8 AND source = 'manual'`,
    )
    .bind(input.title, input.description, input.location, input.start_at, input.end_at, Math.max(1, input.needed), nowIso(), id)
    .run();
}

export const normTitle = (t: string) => t.trim().toLowerCase();

/** Hide one event, or every event sharing its title now and in future syncs. */
export async function hideEvent(event: Event, scope: "one" | "title", byUserId: string) {
  const ts = nowIso();
  if (scope === "one") {
    await db().prepare("UPDATE events SET hidden = 1, updated_at = ?1 WHERE id = ?2").bind(ts, event.id).run();
    return;
  }
  const title = normTitle(event.title);
  await db().batch([
    db().prepare("INSERT OR IGNORE INTO hidden_titles (title, created_by, created_at) VALUES (?1, ?2, ?3)").bind(title, byUserId, ts),
    db().prepare("UPDATE events SET hidden = 1, updated_at = ?1 WHERE hidden = 0 AND lower(trim(title)) = ?2").bind(ts, title),
  ]);
}

/** Unhide one event. If its title is on the hidden list, the whole title comes off the list and all of them come back. */
export async function unhideEvent(event: Event) {
  const ts = nowIso();
  const title = normTitle(event.title);
  // The update runs before the delete so it can still see whether the title was on the list.
  await db().batch([
    db()
      .prepare(
        `UPDATE events SET hidden = 0, updated_at = ?1
         WHERE hidden = 1 AND (id = ?2 OR (lower(trim(title)) = ?3 AND EXISTS (SELECT 1 FROM hidden_titles WHERE title = ?3)))`,
      )
      .bind(ts, event.id, title),
    db().prepare("DELETE FROM hidden_titles WHERE title = ?1").bind(title),
  ]);
}

export type HiddenSummary = { title: string; count: number; byTitle: boolean; sampleId: string; start_at: string };

/**
 * What is currently hidden, for the admin list: one row per title hidden as a whole, and one row
 * per event hidden on its own. Only upcoming events are counted.
 */
export async function listHidden(): Promise<HiddenSummary[]> {
  const rows = await db()
    .prepare(
      `SELECT e.title, COUNT(*) AS count, 1 AS byTitle, MIN(e.id) AS sampleId, MIN(e.start_at) AS start_at
       FROM events e JOIN hidden_titles h ON h.title = lower(trim(e.title))
       WHERE e.hidden = 1 AND e.end_at >= ?1 GROUP BY h.title
       UNION ALL
       SELECT e.title, 1, 0, e.id, e.start_at
       FROM events e WHERE e.hidden = 1 AND e.end_at >= ?1
         AND NOT EXISTS (SELECT 1 FROM hidden_titles h WHERE h.title = lower(trim(e.title)))
       ORDER BY start_at`,
    )
    .bind(nowIso())
    .all<{ title: string; count: number; sampleId: string; byTitle: number; start_at: string }>();
  return rows.results.map((r) => ({ ...r, byTitle: r.byTitle === 1 }));
}

export async function deleteManualEvent(id: string) {
  await db().prepare("DELETE FROM events WHERE id = ?1 AND source = 'manual'").bind(id).run();
}

export type MyShift = Staffer & { event: Event };

export async function listShifts(opts: { userId?: string; fromIso: string }): Promise<MyShift[]> {
  // A person's own shifts include hidden events so nothing they signed up for vanishes; the team view skips them.
  const where = opts.userId ? "AND a.user_id = ?2" : "AND e.hidden = 0";
  const stmt = db().prepare(
    `${STAFF_SQL} JOIN events e ON e.id = a.event_id
     WHERE COALESCE(a.end_at, e.end_at) >= ?1 ${where}
     ORDER BY COALESCE(a.start_at, e.start_at)`,
  );
  const rows = await (opts.userId ? stmt.bind(opts.fromIso, opts.userId) : stmt.bind(opts.fromIso)).all<Staffer & { event_id: string }>();
  if (rows.results.length === 0) return [];
  const ids = [...new Set(rows.results.map((r) => r.event_id))];
  const events = new Map<string, Event>();
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const ev = await db()
      .prepare(`SELECT * FROM events WHERE id IN (${chunk.map((_, j) => `?${j + 1}`).join(",")})`)
      .bind(...chunk)
      .all<Event>();
    for (const e of ev.results) events.set(e.id, e);
  }
  return rows.results.map((r) => ({ ...r, event: events.get(r.event_id)! })).filter((r) => r.event);
}
