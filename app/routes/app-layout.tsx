import { Link, NavLink, Outlet, useLocation, type ShouldRevalidateFunctionArgs } from "react-router";
import type { Route } from "./+types/app-layout";
import { userContext } from "~/context";
import { loginRedirect } from "~/lib/auth.server";
import { listEvents } from "~/lib/events.server";
import { syncLumaIfStale } from "~/lib/luma.server";
import { syncGalleryHoursIfStale } from "~/lib/gallery-hours.server";
import { staffing } from "~/lib/staffing";
import { addDays, dayKey, fmtDayHeading, fmtTime, todayKey } from "~/lib/time";

const requireUser: Route.MiddlewareFunction = ({ request, context }) => {
  if (!context.get(userContext)) loginRedirect(request);
};
// Refresh Luma and the gallery hours before any loader runs, so the marquee and the list agree.
const freshEvents: Route.MiddlewareFunction = async () => {
  await Promise.all([syncLumaIfStale(), syncGalleryHoursIfStale()]);
};
export const middleware: Route.MiddlewareFunction[] = [requireUser, freshEvents];

// Scrolling the week loads more days by changing ?days=, which the marquee doesn't depend on.
export function shouldRevalidate({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  const rest = (u: URL) => {
    const p = new URLSearchParams(u.search);
    p.delete("days");
    return `${u.pathname}?${p}`;
  };
  const onlyDays = currentUrl.searchParams.get("days") !== nextUrl.searchParams.get("days") && rest(currentUrl) === rest(nextUrl);
  return !formMethod && onlyDays ? false : defaultShouldRevalidate;
}

export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  const now = new Date();
  const today = todayKey();
  const upcoming = await listEvents(now.toISOString(), addDays(now, 14).toISOString());
  const gaps = upcoming
    .filter((e) => e.status === "active" && ["none", "partial"].includes(staffing(e.needed, e.staff.length).state))
    .map((e) => {
      const key = dayKey(e.start_at);
      const day = key === today ? "today" : fmtDayHeading(key).replace(/^(\w{3})\w* /, "$1 ");
      return { id: e.id, label: `${day} ${fmtTime(e.start_at)} ${e.title}` };
    });
  return { user: { id: user.id, name: user.name ?? user.email, role: user.role }, gaps };
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const { pathname, search } = useLocation();
  const needs = pathname === "/" && new URLSearchParams(search).get("needs") === "1";
  const item = "flex flex-1 items-center justify-center py-3 text-xl";
  const { gaps } = loaderData;
  const ticker = gaps.length ? gaps : [{ id: "", label: "everything is covered for the next two weeks <3" }];

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="marquee border-b border-line bg-yellow py-1.5 text-lg print:hidden">
        <div className="marquee-track" style={{ animationDuration: `${Math.max(20, ticker.length * 10)}s` }}>
          {[0, 1].map((rep) => (
            <div key={rep} className="marquee-half" aria-hidden={rep === 1}>
              {ticker.map((g, i) => (
                <span key={`${rep}-${i}`} className="marquee-item">
                  {gaps.length ? <span className="font-semibold">needs someone:</span> : null}{" "}
                  {g.id ? (
                    <Link to={`/events/${g.id}`} className="underline" tabIndex={rep === 1 ? -1 : undefined}>
                      {g.label}
                    </Link>
                  ) : (
                    g.label
                  )}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-md flex-1 flex-col print:max-w-none">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-paper px-4 py-3 print:hidden">
          <Link to="/" className="text-2xl font-medium leading-none">
            staff.tiat
          </Link>
          <Link to="/events/new" className="rounded-md border border-ink px-3 py-1 text-lg font-medium leading-tight hover:bg-ink hover:text-paper">
            + event
          </Link>
        </header>

        <main className="flex-1 px-4 pb-24 pt-4 print:p-0">
          <Outlet context={loaderData.user} />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-paper print:hidden">
        <div className="mx-auto flex max-w-md">
          <NavLink to="/" end className={item}>
            <span className={pathname === "/" && !needs ? "font-semibold" : ""}>week</span>
          </NavLink>
          <Link to="/?needs=1" className={item}>
            <span className={needs ? "font-semibold" : ""}>needs staff</span>
          </Link>
          <NavLink to="/me" className={item}>
            {({ isActive }) => <span className={isActive ? "font-semibold" : ""}>me</span>}
          </NavLink>
        </div>
      </nav>
    </div>
  );
}
