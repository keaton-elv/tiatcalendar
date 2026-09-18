import { redirect } from "react-router";
import type { Route } from "./+types/logout";
import { destroySession } from "~/lib/auth.server";

export async function action({ request }: Route.ActionArgs) {
  return redirect("/login", { headers: { "Set-Cookie": await destroySession(request) } });
}

export function loader() {
  return redirect("/");
}
