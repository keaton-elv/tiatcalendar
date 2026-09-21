import { Form, useNavigation } from "react-router";
import { Button, Field, LinkButton, Notice } from "~/components/ui";

export type EventFormValues = {
  title: string;
  date: string;
  start: string;
  end: string;
  needed: number;
  location: string;
  description: string;
};

export function EventForm({
  values,
  error,
  submitLabel,
  cancelTo,
  allowRepeat = false,
  inSeries = false,
}: {
  values: EventFormValues;
  error?: string;
  submitLabel: string;
  cancelTo: string;
  allowRepeat?: boolean;
  inSeries?: boolean;
}) {
  const busy = useNavigation().state !== "idle";
  return (
    <Form method="post" className="flex flex-col gap-4">
      {error && <Notice tone="error">{error}</Notice>}
      <Field label="title">
        <input name="title" defaultValue={values.title} required maxLength={200} autoFocus />
      </Field>
      <Field label="date">
        <input type="date" name="date" defaultValue={values.date} required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="start">
          <input type="time" name="start" defaultValue={values.start} required />
        </Field>
        <Field label="end">
          <input type="time" name="end" defaultValue={values.end} required />
        </Field>
      </div>
      <Field label="people needed">
        <input type="number" name="needed" min={1} max={20} defaultValue={values.needed} required className="w-24" />
      </Field>
      {allowRepeat && (
        <div className="flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap">
            <input type="checkbox" name="repeat" value="1" className="h-5 w-5 accent-ink" />
            <span>repeat weekly</span>
          </label>
          <span className="text-muted">for</span>
          <input type="number" name="weeks" min={2} max={52} defaultValue={8} className="w-16 shrink-0 text-center" />
          <span className="text-muted">weeks</span>
        </div>
      )}
      <Field label="where (optional)">
        <input name="location" defaultValue={values.location} maxLength={200} />
      </Field>
      <Field label="notes (optional)">
        <textarea name="description" defaultValue={values.description} rows={3} maxLength={2000} />
      </Field>
      {inSeries && (
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="radio" name="scope" value="one" defaultChecked className="h-5 w-5 accent-ink" />
            <span>this week only</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="radio" name="scope" value="series" className="h-5 w-5 accent-ink" />
            <span>this + later weeks</span>
          </label>
        </div>
      )}
      <div className="flex gap-3">
        <Button type="submit" disabled={busy} className="flex-1">
          {submitLabel}
        </Button>
        <LinkButton to={cancelTo} variant="ghost">
          cancel
        </LinkButton>
      </div>
    </Form>
  );
}
