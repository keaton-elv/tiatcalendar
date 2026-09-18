import type { Route } from "./+types/ics-mine";
import { icsResponse, userByIcsToken } from "~/lib/ics.server";

export async function loader({ params, request }: Route.LoaderArgs) {
  const user = await userByIcsToken(params.token);
  return icsResponse(request, { userId: user.id, calName: "tiat: my shifts", personal: true });
}
