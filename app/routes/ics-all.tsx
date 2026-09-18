import type { Route } from "./+types/ics-all";
import { db, type User } from "~/lib/db.server";
import { listShifts } from "~/lib/events.server";
import { shiftsToIcs } from "~/lib/ics.server";

export async function loader({ params, request }: Route.LoaderArgs) {
  const user = await db().prepare("SELECT id FROM users WHERE ics_token = ?1 AND active = 1").bind(params.token).first<Pick<User, "id">>();
  if (!user) throw new Response("Not found", { status: 404 });
  const shifts = await listShifts({ fromIso: new Date(Date.now() - 90 * 86_400_000).toISOString() });
  const body = shiftsToIcs(shifts, "tiat: all shifts", false, new URL(request.url).origin);
  return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300" } });
}
