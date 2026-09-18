import { Link, useOutletContext } from "react-router";
import type { Route } from "./+types/week";
import { Pill } from "~/components/ui";
import { listEvents, type EventWithStaff } from "~/lib/events.server";
import { syncLumaIfStale } from "~/lib/luma.server";
import { staffing } from "~/lib/staffing";
import { addDays, dayKey, fmtDayHeading, fmtRange, todayKey } from "~/lib/time";

export function meta() {
  return [{ title: "tiat staff · week" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  await syncLumaIfStale();

  const url = new URL(request.url);
  const needsOnly = url.searchParams.get("needs") === "1";
  const daysAhead = Math.min(90, Math.max(7, Number(url.searchParams.get("days") ?? 14) || 14));

  const now = new Date();
  const events = await listEvents(new Date(now.getTime() - 6 * 3_600_000).toISOString(), addDays(now, daysAhead).toISOString());

  const today = todayKey();
  const days = new Map<string, EventWithStaff[]>();
  for (const e of events) {
    if (needsOnly && !["none", "partial"].includes(staffing(e.needed, e.staff.length, e.status).state)) continue;
    const key = dayKey(e.start_at);
    if (key < today) continue;
    days.set(key, [...(days.get(key) ?? []), e]);
  }

  return {
    needsOnly,
    daysAhead,
    days: [...days.entries()].map(([key, list]) => ({ key, heading: fmtDayHeading(key), isToday: key === today, events: list })),
  };
}

export default function Week({ loaderData }: Route.ComponentProps) {
  const me = useOutletContext<{ id: string }>();
  const { days, needsOnly, daysAhead } = loaderData;
  const more = `/?${needsOnly ? "needs=1&" : ""}days=${Math.min(90, daysAhead + 14)}`;

  return (
    <div>
      <h1 className="sr-only">{needsOnly ? "Events that need staff" : "This week"}</h1>
      {days.length === 0 && (
        <p className="mt-8 text-center text-muted">
          {needsOnly ? "Everything in the next " + daysAhead + " days is staffed." : "Nothing in the next " + daysAhead + " days."}
        </p>
      )}
      {days.map((day) => (
        <section key={day.key} className="mb-6">
          <h2 className="mb-1 border-b-2 border-ink pb-1 text-xl font-bold uppercase tracking-wide">
            {day.isToday ? <span className="hl">Today</span> : day.heading}
            {day.isToday && <span className="ml-2 font-normal text-muted">{day.heading}</span>}
          </h2>
          <ul>
            {day.events.map((e) => (
              <li key={e.id} className="border-b border-faint">
                <Link to={`/events/${e.id}`} className="flex items-start gap-3 py-3 hover:bg-faint">
                  <span className="w-24 shrink-0 pt-0.5 text-muted">{fmtRange(e.start_at, e.end_at)}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block break-words text-xl font-semibold leading-tight ${e.status === "cancelled" ? "line-through text-muted" : ""}`}>
                      {e.title}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                      {e.source === "manual" && <span className="border border-muted px-1 uppercase">manual</span>}
                      {e.staff.length > 0 && (
                        <span>{e.staff.map((s) => (s.user_id === me.id ? "you" : s.name.split(" ")[0])).join(", ")}</span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0"><Pill needed={e.needed} claimed={e.staff.length} status={e.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {daysAhead < 90 && (
        <div className="mt-4 text-center">
          <Link to={more} className="underline">
            Show {Math.min(90, daysAhead + 14)} days
          </Link>
        </div>
      )}
    </div>
  );
}
