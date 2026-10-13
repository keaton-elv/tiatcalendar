import { redirect } from "react-router";
import type { Route } from "./+types/logout";
import { destroySession } from "~/lib/auth.server";

export async function action({ request }: Route.ActionArgs) {
  // Clear-Site-Data wipes saved bank details even when sign-out is tapped before the page's JavaScript
  // (which clears them itself) has loaded.
  return redirect("/login", { headers: { "Set-Cookie": await destroySession(request), "Clear-Site-Data": '"storage"' } });
}

export function loader() {
  return redirect("/");
}
