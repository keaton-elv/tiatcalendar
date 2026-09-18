import { Link, NavLink, Outlet, useLocation } from "react-router";
import type { Route } from "./+types/app-layout";
import { userContext } from "~/context";
import { loginRedirect } from "~/lib/auth.server";

const requireUser: Route.MiddlewareFunction = ({ request, context }) => {
  if (!context.get(userContext)) loginRedirect(request);
};
export const middleware: Route.MiddlewareFunction[] = [requireUser];

export function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  return { user: { id: user.id, name: user.name ?? user.email, role: user.role } };
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const { pathname, search } = useLocation();
  const needs = pathname === "/" && new URLSearchParams(search).get("needs") === "1";
  const item = (active: boolean) =>
    `flex flex-1 items-center justify-center py-3 text-lg uppercase tracking-wide ${active ? "font-bold" : ""}`;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-paper px-4 py-3">
        <Link to="/" className="text-2xl font-bold uppercase leading-none">
          tiat <span className="hl">staff</span>
        </Link>
        <Link
          to="/events/new"
          className="border-2 border-ink px-3 py-1 text-lg font-bold uppercase leading-tight hover:bg-ink hover:text-paper"
        >
          + Event
        </Link>
      </header>

      <main className="flex-1 px-4 pb-24 pt-4">
        <Outlet context={loaderData.user} />
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-paper">
        <div className="mx-auto flex max-w-md">
          <NavLink to="/" end className={item(pathname === "/" && !needs)}>
            <span className={pathname === "/" && !needs ? "hl" : ""}>Week</span>
          </NavLink>
          <Link to="/?needs=1" className={item(needs)}>
            <span className={needs ? "hl" : ""}>Needs staff</span>
          </Link>
          <NavLink to="/me" className={({ isActive }) => item(isActive)}>
            {({ isActive }) => <span className={isActive ? "hl" : ""}>Me</span>}
          </NavLink>
        </div>
      </nav>
    </div>
  );
}
