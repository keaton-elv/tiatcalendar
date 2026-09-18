import type { Route } from "./+types/ics-all";
import { icsResponse, userByIcsToken } from "~/lib/ics.server";

export async function loader({ params, request }: Route.LoaderArgs) {
  await userByIcsToken(params.token); // any active member may read the shared feed
  return icsResponse(request, { calName: "tiat: all shifts", personal: false });
}
