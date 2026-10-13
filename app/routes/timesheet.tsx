import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useFetcher, useOutletContext } from "react-router";
import type { Route } from "./+types/timesheet";
import { Button, Field } from "~/components/ui";
import { userContext } from "~/context";
import { addDaysToKey, todayKey, zonedInputToIso } from "~/lib/time";
import {
  bankLines,
  buildSheet,
  loadBank,
  mergeShifts,
  noBank,
  saveBank,
  sheetHtml,
  sheetText,
  validRouting,
  type BankAccount,
  type SheetField,
} from "~/lib/timesheet";
import { getTimesheetDetails, listWorkedShifts, saveTimesheetDetails, type TimesheetDetails } from "~/lib/timesheet.server";

export function meta() {
  return [{ title: "time sheet · staff.tiat" }];
}

const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Picks up where the last sheet ended. Reopening on the day it was sent shows that sheet again. */
function defaultPeriod(saved: TimesheetDetails | null, today: string) {
  if (saved?.last_from && saved.last_to) {
    return saved.last_to < today ? { from: addDaysToKey(saved.last_to, 1), to: today } : { from: saved.last_from, to: saved.last_to };
  }
  return { from: `${today.slice(0, 8)}01`, to: today };
}

export async function loader({ context }: Route.LoaderArgs) {
  const user = context.get(userContext)!;
  const today = todayKey();
  // A year of history and a month ahead, so changing the dates never waits on the server.
  const min = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 8)}01`;
  const max = addDaysToKey(today, 31);
  const [saved, shifts] = await Promise.all([
    getTimesheetDetails(user.id),
    listWorkedShifts(user.id, zonedInputToIso(`${min}T00:00`), zonedInputToIso(`${addDaysToKey(max, 1)}T00:00`)),
  ]);
  const period = defaultPeriod(saved, today);
  return {
    today,
    min,
    max,
    period: { from: period.from < min ? min : period.from, to: period.to > max ? max : period.to },
    blocks: mergeShifts(shifts),
    name: saved?.full_name ?? user.name ?? "",
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const user = context.get(userContext)!;
  const form = await request.formData();
  if (form.get("intent") !== "save") return { error: "unknown action" };
  const from = String(form.get("from") ?? "");
  const to = String(form.get("to") ?? "");
  const withPeriod = isDay(from) && isDay(to) && from <= to;
  await saveTimesheetDetails(user.id, {
    full_name: String(form.get("name") ?? "").trim().slice(0, 100) || null,
    last_from: withPeriod ? from : null,
    last_to: withPeriod ? to : null,
  });
  return { saved: true };
}

function presets(today: string) {
  const thisMonth = `${today.slice(0, 8)}01`;
  const lastMonthEnd = addDaysToKey(thisMonth, -1);
  return [
    { label: "last 2 weeks", from: addDaysToKey(today, -13), to: today },
    { label: "this month", from: thisMonth, to: today },
    { label: "last month", from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
  ];
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`cursor-pointer rounded-md border px-2.5 py-0.5 transition-colors ${on ? "border-ink text-ink" : "border-faint text-muted hover:border-mid"}`}
    >
      {children}
    </button>
  );
}

const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);

function SheetLine({ label, value }: SheetField) {
  return (
    <div className="whitespace-pre-line break-words">
      <span className="font-semibold">{label}:</span>
      {value.includes("\n") ? "\n" : " "}
      {value || <span className="hl inline-block w-24 print:hidden">&nbsp;</span>}
    </div>
  );
}

export default function Timesheet({ loaderData }: Route.ComponentProps) {
  const { today, min, max, blocks } = loaderData;
  const me = useOutletContext<{ id: string }>();
  const [range, setRange] = useState(loaderData.period);
  const [name, setName] = useState(loaderData.name);
  const [bank, setBank] = useState<BankAccount>(noBank);
  const [detailsOpen, setDetailsOpen] = useState(!loaderData.name);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const savedName = useRef(loaderData.name);
  const fetcher = useFetcher();

  useEffect(() => {
    const saved = loadBank(me.id);
    if (saved) setBank(saved);
    if (!saved || !bankLines(saved)) setDetailsOpen(true);
  }, [me.id]);

  // Typing a date on a keyboard passes through odd years on the way; a reversed range is read the right way round.
  const period = range.from <= range.to ? range : { from: range.to, to: range.from };
  const sheet = buildSheet({ blocks, ...period, name, bank });
  const empty = sheet.rows.length === 0;

  function editBank(change: Partial<BankAccount>) {
    const next = { ...bank, ...change };
    setBank(next);
    saveBank(me.id, next);
  }

  function save(withPeriod: boolean) {
    savedName.current = name;
    fetcher.submit({ intent: "save", name, ...(withPeriod ? period : {}) }, { method: "post" });
  }

  async function copy() {
    save(true);
    const text = sheetText(sheet);
    try {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([sheetHtml(sheet)], { type: "text/html" }) }),
        ]);
      } catch {
        await navigator.clipboard.writeText(text);
      }
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    setTimeout(() => setCopyState("idle"), 2000);
  }

  function print() {
    save(true);
    // The page title becomes the PDF's file name.
    const title = document.title;
    document.title = ["time sheet", name.trim(), `${period.from} to ${period.to}`].filter(Boolean).join(" ");
    window.addEventListener("afterprint", () => (document.title = title), { once: true });
    window.print();
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="print:hidden">
        <Link to="/me" className="text-muted underline">
          ← me
        </Link>
        <h1 className="mt-3 text-3xl font-semibold">time sheet</h1>
      </header>

      <section className="flex flex-col gap-3 print:hidden">
        <div className="grid grid-cols-2 gap-3">
          <Field label="from">
            <input type="date" value={range.from} min={min} max={max} required onChange={(e) => isDay(e.target.value) && setRange((r) => ({ ...r, from: e.target.value }))} />
          </Field>
          <Field label="to">
            <input type="date" value={range.to} min={min} max={max} required onChange={(e) => isDay(e.target.value) && setRange((r) => ({ ...r, to: e.target.value }))} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          {presets(today).map((p) => (
            <Chip key={p.label} on={p.from === range.from && p.to === range.to} onClick={() => setRange({ from: p.from, to: p.to })}>
              {p.label}
            </Chip>
          ))}
        </div>
      </section>

      <details open={detailsOpen} className="print:hidden">
        <summary className="cursor-pointer text-muted underline">your details</summary>
        <div className="mt-3 flex flex-col gap-3">
          <Field label="full name">
            <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== savedName.current && save(false)} maxLength={100} autoComplete="name" />
          </Field>
          <Field label="routing number" hint={bank.routing.length === 9 && !validRouting(bank.routing) ? "check this number" : undefined}>
            <input value={bank.routing} onChange={(e) => editBank({ routing: digits(e.target.value, 9) })} inputMode="numeric" autoComplete="off" />
          </Field>
          <Field label="account number">
            <input value={bank.account} onChange={(e) => editBank({ account: digits(e.target.value, 17) })} inputMode="numeric" autoComplete="off" />
          </Field>
          <div className="flex gap-2">
            {(["checking", "savings"] as const).map((type) => (
              <Chip key={type} on={bank.type === type} onClick={() => editBank({ type })}>
                {type}
              </Chip>
            ))}
          </div>
        </div>
      </details>

      <section className="card p-4 print:border-0 print:p-0" aria-label="preview">
        <div className="flex flex-col gap-1">
          {sheet.head.map((f) => (
            <SheetLine key={f.label} {...f} />
          ))}
        </div>
        <div className="mt-4 font-semibold">Hours Breakdown:</div>
        {empty ? (
          <p className="mt-1 text-muted">no shifts</p>
        ) : (
          <table className="mt-1 w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-line">
                <th className="py-1 pr-3 font-semibold">Date</th>
                <th className="py-1 font-semibold">Hours Worked</th>
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((r) => (
                <tr key={r.day} className="border-b border-faint align-top">
                  <td className="whitespace-nowrap py-1.5 pr-3">{r.date}</td>
                  <td className="py-1.5">
                    {r.worked}
                    <span className="block text-sm text-muted print:hidden">
                      {r.events.map((e, i) => (
                        <Fragment key={e.id}>
                          {i > 0 && " · "}
                          <Link to={`/events/${e.id}`} className="hover:underline">
                            {e.title}
                          </Link>
                        </Fragment>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mt-4 flex flex-col gap-1">
          {sheet.foot.map((f) => (
            <SheetLine key={f.label} {...f} />
          ))}
        </div>
      </section>

      <div className="flex gap-3 print:hidden">
        <Button type="button" onClick={copy} disabled={empty} className="flex-1">
          {copyState === "copied" ? "copied ✓" : copyState === "failed" ? "couldn't copy" : "copy"}
        </Button>
        <Button type="button" variant="secondary" onClick={print} disabled={empty}>
          print / pdf
        </Button>
      </div>
    </div>
  );
}
