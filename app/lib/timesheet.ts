// Client-safe. Turns someone's shifts into the rows, totals and copyable text of a time sheet.
import { addDaysToKey, dayKey, fmtRange, fmtSheetDay, fmtShortDate, zonedInputToIso } from "./time";

// Bank details never go to the server. They stay in this browser, per person so a shared device
// doesn't mix them up, and are forgotten on sign-out. Fixes to a sheet are kept the same way.
const STORAGE_PREFIX = "timesheet-";
const paymentKey = (userId: string) => `${STORAGE_PREFIX}payment:${userId}`;
const fixesKey = (userId: string) => `${STORAGE_PREFIX}fixes:${userId}`;
const addressKey = (userId: string) => `${STORAGE_PREFIX}address:${userId}`;

/** What Mercury needs to pay someone by ACH. The name on the account is the sheet's "Submitted by". */
export type BankAccount = { routing: string; account: string; type: "checking" | "savings" };
export const noBank: BankAccount = { routing: "", account: "", type: "checking" };

/** US routing numbers are 9 digits with a weighted checksum, which catches most typos. */
export function validRouting(n: string): boolean {
  if (!/^\d{9}$/.test(n)) return false;
  const d = [...n].map(Number);
  return (3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + d[2] + d[5] + d[8]) % 10 === 0;
}
export const validAccount = (n: string) => /^\d{4,17}$/.test(n);

export function loadBank(userId: string): BankAccount | null {
  try {
    const v = JSON.parse(localStorage.getItem(paymentKey(userId)) ?? "null");
    if (typeof v?.routing === "string" && typeof v?.account === "string") {
      return { routing: v.routing, account: v.account, type: v.type === "savings" ? "savings" : "checking" };
    }
  } catch {}
  return null;
}

export function saveBank(userId: string, bank: BankAccount) {
  try {
    if (bank.routing || bank.account) localStorage.setItem(paymentKey(userId), JSON.stringify(bank));
    else localStorage.removeItem(paymentKey(userId));
  } catch {}
}

/** The payment lines on the sheet, or nothing until both numbers look right. */
export function bankLines(bank: BankAccount): string {
  if (!validRouting(bank.routing) || !validAccount(bank.account)) return "";
  return [`Routing number: ${bank.routing}`, `Account number: ${bank.account}`, `Account type: ${bank.type === "savings" ? "Savings" : "Checking"}`].join("\n");
}

/** Mercury wants the payee's mailing address on the bill. Kept in the browser like the bank details. */
export function loadAddress(userId: string): string {
  try {
    return localStorage.getItem(addressKey(userId)) ?? "";
  } catch {
    return "";
  }
}

export function saveAddress(userId: string, address: string) {
  try {
    if (address.trim()) localStorage.setItem(addressKey(userId), address);
    else localStorage.removeItem(addressKey(userId));
  } catch {}
}

/** Forgets every saved bank detail and sheet fix on this browser, whoever saved them. */
export function forgetTimesheets() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(STORAGE_PREFIX)) localStorage.removeItem(key);
  } catch {}
}

/** "HH:MM" start and end on a stretch's own day. */
export type Times = { start: string; end: string };
/** Hours worked that aren't on the board, for the sheet only. */
export type AddedHours = Times & { id: string; day: string };
/** Changes made before sending: shifts retimed (keyed by their original start), days skipped, hours added. */
export type Fixes = { times: Record<string, Times>; skipped: string[]; added: AddedHours[] };
export const noFixes: Fixes = { times: {}, skipped: [], added: [] };

export function loadFixes(userId: string): Fixes {
  try {
    const v = JSON.parse(localStorage.getItem(fixesKey(userId)) ?? "null");
    if (v && typeof v.times === "object" && Array.isArray(v.skipped) && Array.isArray(v.added)) return v as Fixes;
  } catch {}
  return noFixes;
}

export function saveFixes(userId: string, fixes: Fixes) {
  try {
    localStorage.setItem(fixesKey(userId), JSON.stringify(fixes));
  } catch {}
}

export type WorkedShift = { eventId: string; title: string; start: string; end: string };

/** Continuous work: overlapping or back-to-back shifts merged into one stretch, so no hour is counted twice. */
export type WorkBlock = { day: string; start: string; end: string; events: { id: string; title: string }[] };

export function mergeBlocks(blocks: WorkBlock[]): WorkBlock[] {
  const merged: WorkBlock[] = [];
  for (const b of blocks.filter((b) => b.end > b.start).sort((a, b) => a.start.localeCompare(b.start))) {
    const last = merged.at(-1);
    if (last && b.start <= last.end) {
      if (b.end > last.end) last.end = b.end;
      last.events.push(...b.events);
    } else {
      merged.push({ ...b, day: dayKey(b.start), events: [...b.events] });
    }
  }
  return merged;
}

export const mergeShifts = (shifts: WorkedShift[]) =>
  mergeBlocks(shifts.map((s) => ({ day: dayKey(s.start), start: s.start, end: s.end, events: [{ id: s.eventId, title: s.title }] })));

/** A stretch with its times fixed by hand, as "HH:MM" on its own day; an end before the start runs past midnight. */
export function retime(b: WorkBlock, start: string, end: string): WorkBlock {
  return {
    ...b,
    start: zonedInputToIso(`${b.day}T${start}`),
    end: zonedInputToIso(`${end < start ? addDaysToKey(b.day, 1) : b.day}T${end}`),
  };
}

export const addedBlock = (a: AddedHours): WorkBlock => retime({ day: a.day, start: "", end: "", events: [] }, a.start, a.end);

export type SheetField = { label: string; value: string };
/** `included` is false for a day left off the sheet: skipped by hand, or edited down to no hours. */
export type SheetRow = { day: string; date: string; hours: number; worked: string; events: WorkBlock["events"]; included: boolean };
export type Sheet = { head: SheetField[]; rows: SheetRow[]; foot: SheetField[] };

/** What the gallery pays per hour, for everyone. Change it here. */
export const HOURLY_RATE = 22;
/** Where time sheets go: Mercury turns emailed PDFs into bills. */
export const BILLS_INBOX = "tiat@ap.mercury.com";

/** Trimmed, with blank lines dropped. */
const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
const round2 = (n: number) => Math.round(n * 100) / 100;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const fmtHours = (h: number) => `${h} ${h === 1 ? "hour" : "hours"}`;
export const fmtMoney = (n: number) => usd.format(n);
/** "$25" for whole dollars, "$22.50" otherwise. */
export const fmtRate = (n: number) => fmtMoney(n).replace(/\.00$/, "");

/** One row per day in [from, to] (inclusive day keys), laid out like the gallery's invoice template. */
export function buildSheet(input: { blocks: WorkBlock[]; from: string; to: string; name: string; address: string; bank: BankAccount; skipped?: string[] }): Sheet {
  const inRange = input.blocks.filter((b) => b.day >= input.from && b.day <= input.to);
  const merged = mergeBlocks(inRange); // hand edits can make stretches overlap
  const days = [...new Set(inRange.map((b) => b.day))].sort();
  const rows = days.map((day) => {
    const blocks = merged.filter((b) => b.day === day);
    const minutes = blocks.reduce((sum, b) => sum + (Date.parse(b.end) - Date.parse(b.start)) / 60_000, 0);
    const hours = round2(minutes / 60);
    return {
      day,
      date: fmtSheetDay(day),
      hours,
      worked: blocks.length ? `${fmtHours(hours)} (${blocks.map((b) => fmtRange(b.start, b.end)).join(", ")})` : fmtHours(0),
      events: inRange.filter((b) => b.day === day).flatMap((b) => b.events),
      included: hours > 0 && !input.skipped?.includes(day),
    };
  });
  // Totals add up the rounded rows, so the sheet sums correctly on paper.
  const totalHours = round2(rows.reduce((sum, r) => sum + (r.included ? r.hours : 0), 0));
  return {
    head: [
      { label: "Invoice Period", value: `${fmtShortDate(input.from)} – ${fmtShortDate(input.to)}` },
      { label: "Submitted by", value: input.name.trim() },
      { label: "Address", value: lines(input.address) },
      { label: "Payment Information", value: bankLines(input.bank) },
    ],
    rows,
    foot: [
      { label: "Total Hours", value: fmtHours(totalHours) },
      { label: "Rate", value: `${fmtRate(HOURLY_RATE)}/hour` },
      { label: "Total Due", value: fmtMoney(round2(totalHours * HOURLY_RATE)) },
    ],
  };
}

const textLine = (f: SheetField) => `${f.label}:${f.value.includes("\n") ? "\n" : " "}${f.value}`.trimEnd();

/** Plain text, for messages and plain-text email. */
export function sheetText(sheet: Sheet): string {
  return [
    ...sheet.head.map(textLine),
    "Hours Breakdown:",
    ...sheet.rows.filter((r) => r.included).map((r) => `${r.date}: ${r.worked}`),
    "",
    ...sheet.foot.map(textLine),
  ].join("\n");
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const htmlLine = (f: SheetField) => `<strong>${f.label}:</strong>${f.value.includes("\n") ? "<br>" : " "}${esc(f.value).replace(/\n/g, "<br>")}`;
const cell = 'style="border:1px solid #999;padding:4px 10px;text-align:left"';

/** HTML, so pasting into a doc or an email keeps the hours as a table. */
export function sheetHtml(sheet: Sheet): string {
  return [
    `<p>${sheet.head.map(htmlLine).join("<br>")}</p>`,
    "<p><strong>Hours Breakdown:</strong></p>",
    `<table style="border-collapse:collapse"><tr><th ${cell}>Date</th><th ${cell}>Hours Worked</th></tr>`,
    ...sheet.rows.filter((r) => r.included).map((r) => `<tr><td ${cell}>${esc(r.date)}</td><td ${cell}>${esc(r.worked)}</td></tr>`),
    "</table>",
    `<p>${sheet.foot.map(htmlLine).join("<br>")}</p>`,
  ].join("");
}
