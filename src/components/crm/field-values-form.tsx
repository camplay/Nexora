"use client";

import { useActionState, useState } from "react";
import { saveFieldValuesAction } from "@/app/app/[tenant]/settings/customize/actions";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatValue, type CustomField, type CustomValues, type FieldEntity } from "@/lib/custom-fields";

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-60";

/** A customer's or lead's own fields: read-only list, or a form for people who may edit. */
export function FieldValuesForm({ slug, entity, id, fields, values, editable }: {
  slug: string; entity: FieldEntity; id: string; fields: CustomField[]; values: CustomValues; editable: boolean;
}) {
  const [state, action] = useActionState<ActionState, FormData>(saveFieldValuesAction, {});
  const [editing, setEditing] = useState(false);
  // Back to the read-only list once a save succeeds (adjusting state during render, not in an effect).
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.ok) setEditing(false);
  }
  if (!editing) {
    return (
      <div className="grid gap-3">
        <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-label">
          {fields.map((f) => (
            <div key={f.id} className="contents">
              <dt className="text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0 break-words">{formatValue(f, values[f.id]) ?? <span className="text-muted-foreground">Not set</span>}</dd>
            </div>
          ))}
        </dl>
        {state.ok && <FormMessage state={state} />}
        {editable && <div><button type="button" className="text-label text-info-ink underline-offset-4 hover:underline" onClick={() => setEditing(true)}>Edit fields</button></div>}
      </div>
    );
  }
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="entity" value={entity} />
      <input type="hidden" name="id" value={id} />
      {fields.map((f) => {
        const name = `field_${f.id}`;
        const v = values[f.id];
        const fid = `cf-${f.id}`;
        return (
          <Field key={f.id} label={f.label} htmlFor={fid}>
            {f.kind === "choice" || f.kind === "yes_no" ? (
              <select id={fid} name={name} className={selectClass}
                defaultValue={f.kind === "yes_no" ? (v === true ? "yes" : v === false ? "no" : "") : typeof v === "string" ? v : ""}>
                <option value="">Not set</option>
                {(f.kind === "yes_no" ? [["yes", "Yes"], ["no", "No"]] : f.options.map((o) => [o, o])).map(([val, label]) => <option key={val} value={val}>{label}</option>)}
              </select>
            ) : (
              <Input id={fid} name={name} type={f.kind === "number" ? "text" : f.kind === "date" ? "date" : "text"}
                inputMode={f.kind === "number" ? "decimal" : undefined} maxLength={500}
                defaultValue={v === undefined || typeof v === "boolean" ? "" : String(v)} />
            )}
          </Field>
        );
      })}
      <div className="flex gap-2">
        <SubmitButton pendingText="Saving…">Save fields</SubmitButton>
        <button type="button" className="text-label text-muted-foreground underline-offset-4 hover:underline" onClick={() => setEditing(false)}>Cancel</button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
