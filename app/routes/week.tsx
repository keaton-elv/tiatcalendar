import { Link, useOutletContext } from "react-router";
import type { Route } from "./+types/week";
import { Notice, Pill } from "~/components/ui";
import { listEvents, type EventWithStaff } from "~/lib/events.server";
import { staffing } from "~/lib/staffing";
import { addDays, dayKey, fmtDayHeading, fmtRange, todayKey } from "~/lib/time";

export function meta() {
  return [{ title: "staff.tiat" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const hidden = url.searchParams.get("hidden");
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
    hiddenNotice: hidden === "title" ? "hidden, now and for future dates with that name" : hidden === "one" ? "hidden" : null,
    needsOnly,
    daysAhead,
    days: [...days.entries()].map(([key, list]) => ({ key, heading: fmtDayHeading(key), isToday: key === today, events: list })),
  };
}

export default function Week({ loaderData }: Route.ComponentProps) {
  const me = useOutletContext<{ id: string }>();
  const { days, needsOnly, daysAhead, hiddenNotice } = loaderData;
  const more = `/?${needsOnly ? "needs=1&" : ""}days=${Math.min(90, daysAhead + 14)}`;

  return (
    <div>
      <h1 className="sr-only">{needsOnly ? "Events that need staff" : "This week"}</h1>
      {hiddenNotice && (
        <div className="mb-4">
          <Notice>
            {hiddenNotice}. undo from <Link to="/me" className="underline">me → hidden</Link>
          </Notice>
        </div>
      )}
      {days.length === 0 && (
        <p className="mt-8 text-center text-muted">
          {needsOnly ? `everything in the next ${daysAhead} days is covered!! <3` : `nothing on the calendar for the next ${daysAhead} days`}
        </p>
      )}
      {days.map((day) => (
        <section key={day.key} className="mb-6">
          <h2 className="mb-2 text-2xl font-semibold">
            {day.isToday ? <span className="hl">today</span> : day.heading}
            {day.isToday && <span className="ml-2 font-normal text-muted">{day.heading}</span>}
          </h2>
          <ul className="flex flex-col gap-2">
            {day.events.map((e) => (
              <li key={e.id}>
                <Link to={`/events/${e.id}`} className="card block px-4 py-3 transition-colors hover:border-mid">
                  <span className="flex items-center justify-between gap-3">
                    <span className="text-muted">{fmtRange(e.start_at, e.end_at)}</span>
                    <Pill needed={e.needed} claimed={e.staff.length} status={e.status} />
                  </span>
                  <span className={`mt-1 block break-words text-xl font-medium leading-tight ${e.status === "cancelled" ? "line-through text-muted" : ""}`}>
                    {e.title}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-2 text-muted">
                    {e.source === "manual" && <span className="tag">not on luma</span>}
                    {e.staff.length > 0 && (
                      <span>{e.staff.map((s) => (s.user_id === me.id ? "you" : s.name.split(" ")[0])).join(" + ")}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {daysAhead < 90 && (
        <div className="mt-4 text-center">
          <Link to={more} className="underline">
            show {Math.min(90, daysAhead + 14)} days →
          </Link>
        </div>
      )}
    </div>
  );
}
