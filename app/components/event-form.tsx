import { Form, useNavigation } from "react-router";
import { Button, Field, LinkButton } from "~/components/ui";

export type EventFormValues = {
  title: string;
  date: string;
  start: string;
  end: string;
  needed: number;
  location: string;
  description: string;
};

export function EventForm({ values, error, submitLabel, cancelTo }: { values: EventFormValues; error?: string; submitLabel: string; cancelTo: string }) {
  const busy = useNavigation().state !== "idle";
  return (
    <Form method="post" className="flex flex-col gap-4">
      {error && <p className="font-bold">{error}</p>}
      <Field label="Title">
        <input name="title" defaultValue={values.title} required maxLength={200} autoFocus />
      </Field>
      <Field label="Date">
        <input type="date" name="date" defaultValue={values.date} required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start">
          <input type="time" name="start" defaultValue={values.start} required />
        </Field>
        <Field label="End" hint="An end before the start means past midnight.">
          <input type="time" name="end" defaultValue={values.end} required />
        </Field>
      </div>
      <Field label="Staff needed">
        <input type="number" name="needed" min={1} max={20} defaultValue={values.needed} required className="w-24" />
      </Field>
      <Field label="Location (optional)">
        <input name="location" defaultValue={values.location} maxLength={200} />
      </Field>
      <Field label="Notes (optional)">
        <textarea name="description" defaultValue={values.description} rows={3} maxLength={2000} />
      </Field>
      <div className="flex gap-3">
        <Button type="submit" disabled={busy} className="flex-1">
          {submitLabel}
        </Button>
        <LinkButton to={cancelTo} variant="ghost">
          Cancel
        </LinkButton>
      </div>
    </Form>
  );
}
