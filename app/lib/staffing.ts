// Client-safe. Derives the staffing pill from an event and its claim count.
export type StaffingState = "none" | "partial" | "full" | "extra" | "cancelled";

export function staffing(needed: number, claimed: number, status: "active" | "cancelled" = "active") {
  if (status === "cancelled") return { state: "cancelled" as const, label: "cancelled" };
  if (claimed === 0) return { state: "none" as const, label: "nobody!" };
  if (claimed < needed) return { state: "partial" as const, label: `${claimed} of ${needed}` };
  if (claimed === needed) return { state: "full" as const, label: "staffed" };
  return { state: "extra" as const, label: `staffed +${claimed - needed}` };
}
