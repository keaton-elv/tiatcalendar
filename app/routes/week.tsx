import { useEffect, useLayoutEffect, useRef } from "react";
import { Link, useLocation, useNavigate, useNavigation, useOutletContext } from "react-router";
import type { Route } from "./+types/week";
import { Notice, Pill } from "~/components/ui";
import { listEvents, type EventWithStaff } from "~/lib/events.server";
import { staffing } from "~/lib/staffing";
import { addDays, dayKey, fmtDayHeading, fmtRange, todayKey } from "~/lib/time";

const FIRST_DAYS = 14;
const MAX_DAYS = 90;
/** After the first two weeks, more comes a month at a time: 30, 60, 90 days. */
const moreDays = (days: number) => Math.min(MAX_DAYS, days < 30 ? 30 : days + 30);

export function meta() {
  return [{ title: "staff.tiat" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const hidden = url.searchParams.get("hidden");
  const needsOnly = url.searchParams.get("needs") === "1";
  const daysAhead = Math.min(MAX_DAYS, Math.max(7, Number(url.searchParams.get("days") ?? FIRST_DAYS) || FIRST_DAYS));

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
    hiddenNotice: hidden === "title" || hidden === "one" ? "hidden" : null,
    needsOnly,
    daysAhead,
    days: [...days.entries()].map(([key, list]) => ({ key, heading: fmtDayHeading(key), isToday: key === today, events: list })),
  };
}

export default function Week({ loaderData }: Route.ComponentProps) {
  const me = useOutletContext<{ id: string }>();
  const { days, needsOnly, daysAhead, hiddenNotice } = loaderData;
  const nextDays = moreDays(daysAhead);
  const more = `/?${needsOnly ? "needs=1&" : ""}days=${nextDays}`;
  const navigate = useNavigate();
  const navigation = useNavigation();
  const loadingMore = navigation.state === "loading" && navigation.location.pathname + navigation.location.search === more;
  const idle = navigation.state === "idle";
  const location = useLocation();
  const here = location.pathname + location.search;
  const end = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  useLayoutEffect(() => {
    busy.current = !idle;
  });

  // Load the next month before the end of the list scrolls into view, keeping the scroll position.
  // A fresh observer after each load also keeps going while the list is still too short to scroll.
  // On a slow phone an observer from the previous list (week vs needs staff) can still report after you switch,
  // so a report only counts while the address bar still shows this list and nothing else is loading.
  useEffect(() => {
    const el = end.current;
    if (!el || days.length === 0 || !idle) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || busy.current || window.location.pathname + window.location.search !== here) return;
        io.disconnect();
        navigate(more, { replace: true, preventScrollReset: true });
      },
      { rootMargin: "0px 0px 600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [more, here, days.length, idle, navigate]);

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
      {daysAhead < MAX_DAYS &&
        (days.length === 0 ? (
          <div className="mt-4 text-center">
            <Link to={more} replace preventScrollReset className="underline">
              show {nextDays} days →
            </Link>
          </div>
        ) : (
          <div ref={end} className="mt-4 h-6 text-center text-muted">
            {loadingMore && "loading…"}
          </div>
        ))}
    </div>
  );
}
