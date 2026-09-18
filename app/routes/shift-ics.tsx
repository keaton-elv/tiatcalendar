import type { Route } from "./+types/shift-ics";
import { userContext } from "~/context";
import { loginRedirect } from "~/lib/auth.server";
import { getShift, shiftDownload } from "~/lib/ics.server";

export async function loader({ params, request, context }: Route.LoaderArgs) {
  if (!context.get(userContext)) loginRedirect(request);
  const shift = await getShift(params.id);
  if (!shift) throw new Response("Not found", { status: 404 });
  return shiftDownload(request, shift);
}
