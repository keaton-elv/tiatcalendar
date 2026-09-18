// Client-safe. Derives the staffing pill from an event and its claim count.
export type StaffingState = "none" | "partial" | "full" | "extra" | "cancelled";

export function staffing(needed: number, claimed: number, status: "active" | "cancelled" = "active") {
  if (status === "cancelled") return { state: "cancelled" as const, label: "Cancelled" };
  if (claimed === 0) return { state: "none" as const, label: "Nobody" };
  if (claimed < needed) return { state: "partial" as const, label: `${claimed} of ${needed}` };
  if (claimed === needed) return { state: "full" as const, label: "Staffed" };
  return { state: "extra" as const, label: `Staffed +${claimed - needed}` };
}
