import { db, nowIso } from "./db.server";
import type { WorkedShift } from "./timesheet";

export type TimesheetDetails = {
  full_name: string | null;
  payment: string | null;
  rate_cents: number | null;
  last_from: string | null;
  last_to: string | null;
};

export async function getTimesheetDetails(userId: string): Promise<TimesheetDetails | null> {
  return db()
    .prepare("SELECT full_name, payment, rate_cents, last_from, last_to FROM timesheet_details WHERE user_id = ?1")
    .bind(userId)
    .first<TimesheetDetails>();
}

/** Saves someone's details. The period only changes when one is given (on copy or print, not on every edit). */
export async function saveTimesheetDetails(userId: string, d: TimesheetDetails) {
  await db()
    .prepare(
      `INSERT INTO timesheet_details (user_id, full_name, payment, rate_cents, last_from, last_to, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(user_id) DO UPDATE SET
         full_name = excluded.full_name, payment = excluded.payment, rate_cents = excluded.rate_cents,
         last_from = COALESCE(excluded.last_from, last_from), last_to = COALESCE(excluded.last_to, last_to),
         updated_at = excluded.updated_at`,
    )
    .bind(userId, d.full_name, d.payment, d.rate_cents, d.last_from, d.last_to, nowIso())
    .run();
}

/**
 * Someone's shifts starting in [from, to), with their own arrive/leave times falling back to the event's.
 * Hidden events still count (they were worked); cancelled ones don't.
 */
export async function listWorkedShifts(userId: string, fromIso: string, toIso: string): Promise<WorkedShift[]> {
  const rows = await db()
    .prepare(
      `SELECT e.id AS eventId, e.title, COALESCE(a.start_at, e.start_at) AS "start", COALESCE(a.end_at, e.end_at) AS "end"
       FROM assignments a JOIN events e ON e.id = a.event_id
       WHERE a.user_id = ?1 AND e.status = 'active'
         AND COALESCE(a.start_at, e.start_at) >= ?2 AND COALESCE(a.start_at, e.start_at) < ?3
       ORDER BY 3`,
    )
    .bind(userId, fromIso, toIso)
    .all<WorkedShift>();
  return rows.results;
}
