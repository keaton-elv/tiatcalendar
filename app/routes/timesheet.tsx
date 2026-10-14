import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useFetcher, useOutletContext } from "react-router";
import type { Route } from "./+types/timesheet";
import { Button, Field } from "~/components/ui";
import { userContext } from "~/context";
import { addDaysToKey, isoToZonedInput, todayKey, zonedInputToIso } from "~/lib/time";
import {
  BILLS_INBOX,
  addedBlock,
  bankLines,
  buildSheet,
  loadAddress,
  loadBank,
  loadFixes,
  mergeShifts,
  noBank,
  noFixes,
  retime,
  saveAddress,
  saveBank,
  saveFixes,
  sheetHtml,
  sheetText,
  validRouting,
  type AddedHours,
  type BankAccount,
  type Fixes,
  type SheetField,
  type WorkBlock,
} from "~/lib/timesheet";
import { getTimesheetDetails, listWorkedShifts, saveTimesheetDetails, type TimesheetDetails } from "~/lib/timesheet.server";

// No title here: the page renders its own, below.
export function meta() {
  return [];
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
const isTime = (v: string) => /^\d{2}:\d{2}$/.test(v);
const clock = (iso: string) => isoToZonedInput(iso).slice(11, 16);

/** Shows `done` for two seconds after `run` succeeds, then goes back to idle. */
function useFlash() {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  async function flash(run: () => Promise<void>) {
    try {
      await run();
      setState("done");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  }
  return [state, flash] as const;
}

const icon = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

function CopyIcon() {
  return (
    <svg {...icon}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg {...icon}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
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

export default function Timesheet({ loaderData }: Route.ComponentProps) {
  const { today, min, max, blocks } = loaderData;
  const me = useOutletContext<{ id: string }>();
  const [range, setRange] = useState(loaderData.period);
  const [name, setName] = useState(loaderData.name);
  const [address, setAddress] = useState("");
  const [bank, setBank] = useState<BankAccount>(noBank);
  const [detailsOpen, setDetailsOpen] = useState(!loaderData.name);
  const [copyState, flashCopy] = useFlash();
  const [inboxState, flashInbox] = useFlash();
  // Fixes before sending change the sheet, not the shifts on the board.
  const [fixes, setFixes] = useState<Fixes>(noFixes);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<AddedHours, "id"> | null>(null);
  const savedName = useRef(loaderData.name);
  const fetcher = useFetcher();

  useEffect(() => {
    const saved = loadBank(me.id);
    if (saved) setBank(saved);
    const savedAddress = loadAddress(me.id);
    setAddress(savedAddress);
    if (!saved || !bankLines(saved) || !savedAddress) setDetailsOpen(true);
    setFixes(loadFixes(me.id));
  }, [me.id]);

  // Typing a date on a keyboard passes through odd years on the way; a reversed range is read the right way round.
  const period = range.from <= range.to ? range : { from: range.to, to: range.from };
  const timesOf = (b: WorkBlock) => fixes.times[b.start] ?? { start: clock(b.start), end: clock(b.end) };
  const fixed = [
    ...blocks.map((b) => (fixes.times[b.start] ? retime(b, fixes.times[b.start].start, fixes.times[b.start].end) : b)),
    ...fixes.added.map(addedBlock),
  ];
  const sheet = buildSheet({ blocks: fixed, ...period, name, address, bank, skipped: fixes.skipped });
  const empty = !sheet.rows.some((r) => r.included);
  const edited = (day: string) => fixes.skipped.includes(day) || blocks.some((b) => b.day === day && fixes.times[b.start]);
  const addedOn = (day: string) => fixes.added.filter((a) => a.day === day);
  const notes = (day: string) => [addedOn(day).length > 0 && "added", edited(day) && "edited"].filter(Boolean).join(" · ");
  const draftReady =
    draft && isDay(draft.day) && draft.day >= period.from && draft.day <= period.to && isTime(draft.start) && isTime(draft.end) && draft.start !== draft.end;

  function fix(change: (f: Fixes) => Fixes) {
    const next = change(fixes);
    setFixes(next);
    saveFixes(me.id, next);
  }
  function setTime(b: WorkBlock, which: "start" | "end", value: string) {
    if (isTime(value)) fix((f) => ({ ...f, times: { ...f.times, [b.start]: { ...timesOf(b), [which]: value } } }));
  }
  function setAdded(id: string, which: "start" | "end", value: string) {
    if (isTime(value)) fix((f) => ({ ...f, added: f.added.map((a) => (a.id === id ? { ...a, [which]: value } : a)) }));
  }
  function toggleSkip(day: string) {
    fix((f) => ({ ...f, skipped: f.skipped.includes(day) ? f.skipped.filter((d) => d !== day) : [...f.skipped, day] }));
  }
  function resetDay(day: string) {
    const starts = new Set(blocks.filter((b) => b.day === day).map((b) => b.start));
    fix((f) => ({ ...f, times: Object.fromEntries(Object.entries(f.times).filter(([start]) => !starts.has(start))), skipped: f.skipped.filter((d) => d !== day) }));
  }
  function addDraft() {
    if (!draft || !draftReady) return;
    const id = Math.random().toString(36).slice(2, 10);
    fix((f) => ({ ...f, added: [...f.added, { id, ...draft }], skipped: f.skipped.filter((d) => d !== draft.day) }));
    setDraft(null);
  }

  function editBank(change: Partial<BankAccount>) {
    const next = { ...bank, ...change };
    setBank(next);
    saveBank(me.id, next);
  }

  function editAddress(value: string) {
    setAddress(value);
    saveAddress(me.id, value);
  }

  function save(withPeriod: boolean) {
    savedName.current = name;
    fetcher.submit({ intent: "save", name, ...(withPeriod ? period : {}) }, { method: "post" });
  }

  function copy() {
    save(true);
    const text = sheetText(sheet);
    flashCopy(async () => {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([sheetHtml(sheet)], { type: "text/html" }) }),
        ]);
      } catch {
        await navigator.clipboard.writeText(text);
      }
    });
  }

  // The page title becomes the PDF's file name. It follows the sheet at all times because a phone names the
  // file when you share from the print preview, well after the button was tapped.
  const fileName = ["time sheet", name.trim(), `${period.from} to ${period.to}`].filter(Boolean).join(" ");

  // Opens the browser's print dialog, which is how a page saves itself as a PDF ("save as pdf", or share on a phone).
  function savePdf() {
    save(true);
    window.print();
  }

  return (
    <div className="flex flex-col gap-5">
      <title>{fileName}</title>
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
          <Field label="address">
            <textarea value={address} onChange={(e) => editAddress(e.target.value)} rows={2} maxLength={200} autoComplete="off" />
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
        {sheet.rows.length === 0 ? (
          <p className="mt-1 text-muted">no shifts</p>
        ) : (
          <table className="mt-1 w-full table-fixed border-collapse text-left">
            <thead>
              <tr className="border-b border-line">
                <th className="w-32 py-1 pr-3 font-semibold">Date</th>
                <th className="py-1 font-semibold">Hours Worked</th>
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((r) => (
                <Fragment key={r.day}>
                  <tr className={`align-top ${editing === r.day ? "" : "border-b border-faint"} ${r.included ? "" : "text-muted print:hidden"}`}>
                    <td className={`whitespace-nowrap py-1.5 pr-3 ${r.included ? "" : "line-through"}`}>{r.date}</td>
                    <td className="py-1.5">
                      <span className={r.included ? "" : "line-through"}>{r.worked}</span>
                      <span className="flex items-baseline justify-between gap-2 text-sm text-muted print:hidden">
                        <span>
                          {r.events.map((e, i) => (
                            <Fragment key={e.id}>
                              {i > 0 && " · "}
                              <Link to={`/events/${e.id}`} className="hover:underline">
                                {e.title}
                              </Link>
                            </Fragment>
                          ))}
                          {notes(r.day) && (r.events.length ? ` · ${notes(r.day)}` : notes(r.day))}
                        </span>
                        {editing !== r.day && (
                          <button type="button" onClick={() => setEditing(r.day)} className="shrink-0 cursor-pointer underline">
                            edit
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                  {editing === r.day && (
                    <tr className="border-b border-faint print:hidden">
                      <td colSpan={2} className="pb-3">
                        <div className="flex flex-col gap-2">
                          {blocks
                            .filter((b) => b.day === r.day)
                            .map((b) => (
                              <div key={b.start} className="flex items-center gap-2">
                                <input type="time" aria-label="start" value={timesOf(b).start} onChange={(e) => setTime(b, "start", e.target.value)} className="min-w-0 flex-1" />
                                <span>–</span>
                                <input type="time" aria-label="end" value={timesOf(b).end} onChange={(e) => setTime(b, "end", e.target.value)} className="min-w-0 flex-1" />
                              </div>
                            ))}
                          {addedOn(r.day).map((a) => (
                            <div key={a.id} className="flex items-center gap-2">
                              <input type="time" aria-label="start" value={a.start} onChange={(e) => setAdded(a.id, "start", e.target.value)} className="min-w-0 flex-1" />
                              <span>–</span>
                              <input type="time" aria-label="end" value={a.end} onChange={(e) => setAdded(a.id, "end", e.target.value)} className="min-w-0 flex-1" />
                              <button type="button" onClick={() => fix((f) => ({ ...f, added: f.added.filter((x) => x.id !== a.id) }))} className="cursor-pointer px-1 text-sm text-muted underline">
                                remove
                              </button>
                            </div>
                          ))}
                          <div className="flex items-center gap-2 text-sm">
                            <Chip on={fixes.skipped.includes(r.day)} onClick={() => toggleSkip(r.day)}>
                              skip
                            </Chip>
                            {edited(r.day) && (
                              <button type="button" onClick={() => resetDay(r.day)} className="cursor-pointer px-1 text-muted underline">
                                reset
                              </button>
                            )}
                            <button type="button" onClick={() => setEditing(null)} className="ml-auto cursor-pointer px-1 underline">
                              done
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        {draft ? (
          <div className="mt-3 flex flex-col gap-2 print:hidden">
            <input type="date" aria-label="day" value={draft.day} min={period.from} max={period.to} onChange={(e) => isDay(e.target.value) && setDraft({ ...draft, day: e.target.value })} />
            <div className="flex items-center gap-2">
              <input type="time" aria-label="start" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} className="min-w-0 flex-1" />
              <span>–</span>
              <input type="time" aria-label="end" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} className="min-w-0 flex-1" />
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" onClick={addDraft} disabled={!draftReady} className="px-3 py-1 text-sm">
                add
              </Button>
              <button type="button" onClick={() => setDraft(null)} className="cursor-pointer px-1 text-sm text-muted underline">
                cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setDraft({ day: today >= period.from && today <= period.to ? today : period.to, start: "", end: "" })}
            className="mt-2 cursor-pointer text-sm text-muted underline print:hidden"
          >
            + add hours
          </button>
        )}
        <div className="mt-4 flex flex-col gap-1">
          {sheet.foot.map((f) => (
            <SheetLine key={f.label} {...f} />
          ))}
        </div>
      </section>

      <div className="flex flex-col gap-3 print:hidden">
        <div>
          <span className="mb-1 block text-muted">send to</span>
          <button
            type="button"
            onClick={() => flashInbox(() => navigator.clipboard.writeText(BILLS_INBOX))}
            aria-label={`copy ${BILLS_INBOX}`}
            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-faint px-3 py-2 text-left transition-colors hover:border-mid"
          >
            <span className="truncate">{BILLS_INBOX}</span>
            <span className="flex shrink-0 items-center gap-1 text-muted">
              {inboxState === "failed" && <span className="text-sm">couldn't copy</span>}
              {inboxState === "done" ? <CheckIcon /> : <CopyIcon />}
            </span>
          </button>
        </div>
        <div className="flex gap-3">
          <Button type="button" onClick={savePdf} disabled={empty} className="flex-1">
            pdf
          </Button>
          <Button type="button" variant="secondary" onClick={copy} disabled={empty}>
            {copyState === "done" ? "copied ✓" : copyState === "failed" ? "couldn't copy" : "copy text"}
          </Button>
        </div>
      </div>
    </div>
  );
}
