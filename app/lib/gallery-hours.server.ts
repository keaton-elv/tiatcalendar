import { db, getMeta, newId, nowIso, setMeta, type Event } from "./db.server";
import { addDaysToKey, todayKey, weekdayOfKey, zonedInputToIso } from "./time";

// When the gallery is open, by weekday (0 = sunday). Every open day gets a "gallery hours" event on the board.
// Like Luma, this is the source of truth: change the hours here and upcoming days follow; past days stay as they were.
const GALLERY_HOURS: Record<number, { start: string; end: string }> = {
  4: { start: "14:00", end: "18:00" }, // thursday
  5: { start: "14:00", end: "18:00" }, // friday
  6: { start: "12:00", end: "17:00" }, // saturday
};
const TITLE = "gallery hours";
const LOCATION = "151 powell";
const DAYS_AHEAD = 30;
const UID = "gallery-hours:"; // + YYYY-MM-DD, so the unique external_uid keeps one event per day

/** Gallery hours come from the schedule above, so like Luma events they are not edited or deleted by hand. */
export const isGalleryHours = (event: Pick<Event, "external_uid">) => event.external_uid?.startsWith(UID) ?? false;

/** Runs the sync once a day, and again as soon as the schedule above changes. Errors are logged, never thrown. */
export async function syncGalleryHoursIfStale(): Promise<void> {
  const today = todayKey();
  const stamp = `${today} ${JSON.stringify([GALLERY_HOURS, TITLE, LOCATION, DAYS_AHEAD])}`;
  try {
    if ((await getMeta("gallery_hours_sync")) === stamp) return;
    await syncGalleryHours(today);
    await setMeta("gallery_hours_sync", stamp);
  } catch (err) {
    console.error("Gallery hours sync failed", err);
  }
}

async function syncGalleryHours(today: string): Promise<void> {
  const ts = nowIso();
  const days = Array.from({ length: DAYS_AHEAD + 1 }, (_, i) => addDaysToKey(today, i)).filter((key) => GALLERY_HOURS[weekdayOfKey(key)]);

  // Same upsert as the Luma sync: only new or changed days are written. `needed`, `hidden` and signups are ours.
  const stmt = db().prepare(
    `INSERT INTO events (id, source, external_uid, title, location, start_at, end_at, needed, status, created_at, updated_at)
     VALUES (?1, 'manual', ?2, ?3, ?4, ?5, ?6, 1, 'active', ?7, ?7)
     ON CONFLICT(external_uid) DO UPDATE SET
       title = excluded.title, location = excluded.location, start_at = excluded.start_at, end_at = excluded.end_at,
       status = excluded.status, updated_at = excluded.updated_at
     WHERE title IS NOT excluded.title OR location IS NOT excluded.location OR start_at IS NOT excluded.start_at
        OR end_at IS NOT excluded.end_at OR status IS NOT excluded.status`,
  );
  const batch = days.map((key) => {
    const { start, end } = GALLERY_HOURS[weekdayOfKey(key)];
    return stmt.bind(newId(), UID + key, TITLE, LOCATION, zonedInputToIso(`${key}T${start}`), zonedInputToIso(`${key}T${end}`), ts);
  });
  for (let i = 0; i < batch.length; i += 50) await db().batch(batch.slice(i, i + 50));

  // Days in that window that are no longer open are cancelled rather than deleted, so nobody's signup vanishes silently.
  const open = new Set(days.map((key) => UID + key));
  const windowEnd = zonedInputToIso(`${addDaysToKey(today, DAYS_AHEAD + 1)}T00:00`);
  const upcoming = await db()
    .prepare("SELECT id, external_uid FROM events WHERE external_uid LIKE ?1 AND status = 'active' AND start_at > ?2 AND start_at < ?3")
    .bind(`${UID}%`, ts, windowEnd)
    .all<{ id: string; external_uid: string }>();
  const closed = upcoming.results.filter((r) => !open.has(r.external_uid));
  if (closed.length) {
    const cancel = db().prepare("UPDATE events SET status = 'cancelled', updated_at = ?1 WHERE id = ?2");
    await db().batch(closed.map((r) => cancel.bind(ts, r.id)));
  }

  // If an admin hid every "gallery hours", new days stay hidden too.
  await db()
    .prepare("UPDATE events SET hidden = 1 WHERE external_uid LIKE ?1 AND hidden = 0 AND lower(trim(title)) IN (SELECT title FROM hidden_titles)")
    .bind(`${UID}%`)
    .run();
}
