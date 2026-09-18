// Client-safe helpers for one-off "add to calendar" links.

export const GALLERY_ADDRESS = "151 Powell St, San Francisco, CA 94102";

/** UTC ISO → 20260919T020000Z */
export function icsStamp(iso: string): string {
  return iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Opens Google Calendar's prefilled "new event" screen. Works in the app and on the web, no permissions needed. */
export function googleEventUrl(input: { title: string; start: string; end: string; details?: string; location?: string | null }): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: input.title,
    dates: `${icsStamp(input.start)}/${icsStamp(input.end)}`,
    details: input.details ?? "",
    location: input.location ?? GALLERY_ADDRESS,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
