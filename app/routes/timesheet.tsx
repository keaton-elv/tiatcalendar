import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useFetcher, useOutletContext } from "react-router";
import type { Route } from "./+types/timesheet";
import { Button, Field } from "~/components/ui";
import { userContext } from "~/context";
import { addDaysToKey, todayKey, zonedInputToIso } from "~/lib/time";
import { buildSheet, mergeShifts, sheetHtml, sheetText, type SheetField } from "~/lib/timesheet";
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
    details: {
      name: saved?.full_name ?? user.name ?? "",
      rate: saved?.rate_cents == null ? "" : String(saved.rate_cents / 100),
    },
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const user = context.get(userContext)!;
  const form = await request.formData();
  if (form.get("intent") !== "save") return { error: "unknown action" };
  const text = (key: string, max: number) => String(form.get(key) ?? "").trim().slice(0, max) || null;
  const rateRaw = String(form.get("rate") ?? "").trim();
  const rate = Number(rateRaw);
  const from = String(form.get("from") ?? "");
  const to = String(form.get("to") ?? "");
  const withPeriod = isDay(from) && isDay(to) && from <= to;
  await saveTimesheetDetails(user.id, {
    full_name: text("name", 100),
    rate_cents: rateRaw && Number.isFinite(rate) && rate >= 0 ? Math.round(Math.min(rate, 10_000) * 100) : null,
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

function SheetLine({ label, value }: SheetField) {
  return (
    <div className="whitespace-pre-line break-words">
      <span className="font-semibold">{label}:</span>
      {value.includes("\n") ? "\n" : " "}
      {value || <span className="hl inline-block w-24 print:hidden">&nbsp;</span>}
    </div>
  );
}

// Payment details never go to the server. They stay in this browser, per person, so a shared device doesn't mix them up.
const paymentKey = (userId: string) => `timesheet-payment:${userId}`;

export default function Timesheet({ loaderData }: Route.ComponentProps) {
  const { today, min, max, blocks } = loaderData;
  const me = useOutletContext<{ id: string }>();
  const [range, setRange] = useState(loaderData.period);
  const [details, setDetails] = useState({ ...loaderData.details, payment: "" });
  const [detailsOpen, setDetailsOpen] = useState(!(loaderData.details.name && loaderData.details.rate));
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const lastSaved = useRef(loaderData.details);
  const fetcher = useFetcher();

  useEffect(() => {
    let payment: string | null = null;
    try {
      payment = localStorage.getItem(paymentKey(me.id));
    } catch {}
    if (payment) setDetails((d) => ({ ...d, payment }));
    else setDetailsOpen(true);
  }, [me.id]);

  // Typing a date on a keyboard passes through odd years on the way; a reversed range is read the right way round.
  const period = range.from <= range.to ? range : { from: range.to, to: range.from };
  const rate = details.rate.trim() === "" ? NaN : Number(details.rate);
  const sheet = buildSheet({ blocks, ...period, name: details.name, payment: details.payment, rate: Number.isFinite(rate) && rate >= 0 ? rate : null });
  const empty = sheet.rows.length === 0;

  const edit = (key: "name" | "rate") => (e: React.ChangeEvent<HTMLInputElement>) => setDetails((d) => ({ ...d, [key]: e.target.value }));

  function editPayment(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const payment = e.target.value;
    setDetails((d) => ({ ...d, payment }));
    try {
      if (payment) localStorage.setItem(paymentKey(me.id), payment);
      else localStorage.removeItem(paymentKey(me.id));
    } catch {}
  }

  function save(withPeriod: boolean) {
    const { name, rate } = details;
    lastSaved.current = { name, rate };
    fetcher.submit({ intent: "save", name, rate, ...(withPeriod ? period : {}) }, { method: "post" });
  }
  function saveIfChanged() {
    const s = lastSaved.current;
    if (s.name !== details.name || s.rate !== details.rate) save(false);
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
    document.title = ["time sheet", details.name.trim(), `${period.from} to ${period.to}`].filter(Boolean).join(" ");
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
          {presets(today).map((p) => {
            const on = p.from === range.from && p.to === range.to;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => setRange({ from: p.from, to: p.to })}
                className={`cursor-pointer rounded-md border px-2.5 py-0.5 transition-colors ${on ? "border-ink text-ink" : "border-faint text-muted hover:border-mid"}`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </section>

      <details open={detailsOpen} className="print:hidden">
        <summary className="cursor-pointer text-muted underline">your details</summary>
        <div className="mt-3 flex flex-col gap-3">
          <Field label="full name">
            <input value={details.name} onChange={edit("name")} onBlur={saveIfChanged} maxLength={100} autoComplete="name" />
          </Field>
          <Field label="payment info">
            <textarea value={details.payment} onChange={editPayment} rows={2} maxLength={500} placeholder="venmo, zelle or bank details" />
          </Field>
          <Field label="hourly rate">
            <span className="flex items-center gap-2">
              <span className="text-xl">$</span>
              <input type="number" inputMode="decimal" min={0} step="0.01" value={details.rate} onChange={edit("rate")} onBlur={saveIfChanged} className="w-28" />
            </span>
          </Field>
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
