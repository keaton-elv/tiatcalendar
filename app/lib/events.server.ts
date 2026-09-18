import { db, newId, nowIso, type Event } from "./db.server";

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
       WHERE e.end_at >= ?1 AND e.start_at < ?2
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

export async function createManualEvent(input: ManualEventInput, createdBy: string): Promise<string> {
  const id = newId();
  const ts = nowIso();
  await db()
    .prepare(
      `INSERT INTO events (id, source, external_uid, title, description, url, location, start_at, end_at, needed, status, created_by, created_at, updated_at)
       VALUES (?1, 'manual', NULL, ?2, ?3, NULL, ?4, ?5, ?6, ?7, 'active', ?8, ?9, ?9)`,
    )
    .bind(id, input.title, input.description, input.location, input.start_at, input.end_at, Math.max(1, input.needed), createdBy, ts)
    .run();
  return id;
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

export async function deleteManualEvent(id: string) {
  await db().prepare("DELETE FROM events WHERE id = ?1 AND source = 'manual'").bind(id).run();
}

export type MyShift = Staffer & { event: Event };

export async function listShifts(opts: { userId?: string; fromIso: string }): Promise<MyShift[]> {
  const where = opts.userId ? "AND a.user_id = ?2" : "";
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
