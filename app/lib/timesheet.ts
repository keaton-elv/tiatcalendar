// Client-safe. Turns someone's shifts into the rows, totals and copyable text of a time sheet.
import { dayKey, fmtRange, fmtSheetDay, fmtShortDate } from "./time";

// Bank details never go to the server. They stay in this browser, per person so a shared device
// doesn't mix them up, and are forgotten on sign-out.
const PAYMENT_KEY = "timesheet-payment:";
const paymentKey = (userId: string) => `${PAYMENT_KEY}${userId}`;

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

/** Forgets every saved payment detail on this browser, whoever saved it. */
export function forgetPaymentDetails() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PAYMENT_KEY)) localStorage.removeItem(key);
  } catch {}
}

export type WorkedShift = { eventId: string; title: string; start: string; end: string };

/** Continuous work: overlapping or back-to-back shifts merged into one stretch, so no hour is counted twice. */
export type WorkBlock = { day: string; start: string; end: string; events: { id: string; title: string }[] };

export function mergeShifts(shifts: WorkedShift[]): WorkBlock[] {
  const blocks: WorkBlock[] = [];
  const sorted = shifts.filter((s) => s.end > s.start).sort((a, b) => a.start.localeCompare(b.start));
  for (const s of sorted) {
    const last = blocks.at(-1);
    if (last && s.start <= last.end) {
      if (s.end > last.end) last.end = s.end;
      last.events.push({ id: s.eventId, title: s.title });
    } else {
      blocks.push({ day: dayKey(s.start), start: s.start, end: s.end, events: [{ id: s.eventId, title: s.title }] });
    }
  }
  return blocks;
}

export type SheetField = { label: string; value: string };
export type SheetRow = { day: string; date: string; hours: number; worked: string; events: WorkBlock["events"] };
export type Sheet = { head: SheetField[]; rows: SheetRow[]; foot: SheetField[] };

/** What the gallery pays per hour, for everyone. Change it here. */
export const HOURLY_RATE = 22;

const round2 = (n: number) => Math.round(n * 100) / 100;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const fmtHours = (h: number) => `${h} ${h === 1 ? "hour" : "hours"}`;
export const fmtMoney = (n: number) => usd.format(n);
/** "$25" for whole dollars, "$22.50" otherwise. */
export const fmtRate = (n: number) => fmtMoney(n).replace(/\.00$/, "");

/** One row per day in [from, to] (inclusive day keys), laid out like the gallery's invoice template. */
export function buildSheet(input: { blocks: WorkBlock[]; from: string; to: string; name: string; bank: BankAccount }): Sheet {
  const byDay = new Map<string, WorkBlock[]>();
  for (const b of input.blocks) {
    if (b.day >= input.from && b.day <= input.to) byDay.set(b.day, [...(byDay.get(b.day) ?? []), b]);
  }
  const rows = [...byDay].map(([day, blocks]) => {
    const minutes = blocks.reduce((sum, b) => sum + (Date.parse(b.end) - Date.parse(b.start)) / 60_000, 0);
    const hours = round2(minutes / 60);
    return {
      day,
      date: fmtSheetDay(day),
      hours,
      worked: `${fmtHours(hours)} (${blocks.map((b) => fmtRange(b.start, b.end)).join(", ")})`,
      events: blocks.flatMap((b) => b.events),
    };
  });
  // Totals add up the rounded rows, so the sheet sums correctly on paper.
  const totalHours = round2(rows.reduce((sum, r) => sum + r.hours, 0));
  return {
    head: [
      { label: "Invoice Period", value: `${fmtShortDate(input.from)} – ${fmtShortDate(input.to)}` },
      { label: "Submitted by", value: input.name.trim() },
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
    ...sheet.rows.map((r) => `${r.date}: ${r.worked}`),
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
    ...sheet.rows.map((r) => `<tr><td ${cell}>${esc(r.date)}</td><td ${cell}>${esc(r.worked)}</td></tr>`),
    "</table>",
    `<p>${sheet.foot.map(htmlLine).join("<br>")}</p>`,
  ].join("");
}
