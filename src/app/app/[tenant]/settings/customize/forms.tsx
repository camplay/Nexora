"use client";

import { useActionState, useState } from "react";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FIELD_ENTITIES, FIELD_ENTITY_LABELS, FIELD_KINDS, FIELD_KIND_LABELS, type CustomField } from "@/lib/custom-fields";
import { INDUSTRIES } from "@/lib/options";
import { addFieldAction, applyStarterAction, deleteFieldAction, saveAiNotesAction, setIndustryAction } from "./actions";

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-60";

export function IndustryForm({ slug, industry }: { slug: string; industry: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(setIndustryAction, {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="slug" value={slug} />
      <Field label="Your industry" htmlFor="industry" className="min-w-60 flex-1">
        <select id="industry" name="industry" className={selectClass} defaultValue={industry ?? ""}>
          <option value="" disabled>Choose your industry</option>
          {INDUSTRIES.map((i) => <option key={i} value={i}>{i}</option>)}
        </select>
      </Field>
      <SubmitButton variant="outline" pendingText="Saving…">Save industry</SubmitButton>
      <div className="basis-full"><FormMessage state={state} /></div>
    </form>
  );
}

export function ApplyStarterButton({ slug }: { slug: string }) {
  const [state, action] = useActionState<ActionState, FormData>(applyStarterAction, {});
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="slug" value={slug} />
      <div><SubmitButton pendingText="Adding…">Add starter setup</SubmitButton></div>
      <FormMessage state={state} />
    </form>
  );
}

export function AiNotesForm({ slug, notes, editable }: { slug: string; notes: string | null; editable: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(saveAiNotesAction, {});
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="slug" value={slug} />
      <Field label="Notes for AI" htmlFor="ai_notes" error={state.fieldErrors?.ai_notes}
        hint="Plain instructions AI follows when it writes for you, like “We don't do same-day jobs” or “Always mention our 1-year warranty.” Up to 2,000 characters.">
        <Textarea id="ai_notes" name="ai_notes" rows={5} maxLength={2000} defaultValue={notes ?? ""} disabled={!editable} />
      </Field>
      {editable && <div><SubmitButton pendingText="Saving…">Save notes</SubmitButton></div>}
      <FormMessage state={state} />
    </form>
  );
}

export function AddFieldForm({ slug }: { slug: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addFieldAction, {});
  const [kind, setKind] = useState("text");
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4 rounded-md border p-4" noValidate>
      <input type="hidden" name="slug" value={slug} />
      <h3 className="text-label font-semibold">Add a field</h3>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name" htmlFor="cf-label" error={fe.label}>
          <Input id="cf-label" name="label" maxLength={60} placeholder="Gate code" required />
        </Field>
        <Field label="On" htmlFor="cf-entity" error={fe.entity}>
          <select id="cf-entity" name="entity" className={selectClass} defaultValue="contact">
            {FIELD_ENTITIES.map((e) => <option key={e} value={e}>{FIELD_ENTITY_LABELS[e]}</option>)}
          </select>
        </Field>
        <Field label="Type" htmlFor="cf-kind" error={fe.kind}>
          <select id="cf-kind" name="kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value)}>
            {FIELD_KINDS.map((k) => <option key={k} value={k}>{FIELD_KIND_LABELS[k]}</option>)}
          </select>
        </Field>
      </div>
      {kind === "choice" && (
        <Field label="Choices" htmlFor="cf-options" error={fe.options} hint="One per line, 2 to 20.">
          <Textarea id="cf-options" name="options" rows={4} />
        </Field>
      )}
      <div><SubmitButton pendingText="Adding…">Add field</SubmitButton></div>
      <FormMessage state={state} />
    </form>
  );
}

export function DeleteFieldButton({ slug, field }: { slug: string; field: CustomField }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteFieldAction, {});
  return (
    <form action={action} className="flex items-center gap-2"
      onSubmit={(e) => { if (!window.confirm(`Remove the field "${field.label}"? What was filled in stops showing.`)) e.preventDefault(); }}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={field.id} />
      <SubmitButton variant="ghost" size="sm" pendingText="Removing…" ariaLabel={`Remove ${field.label}`}>Remove</SubmitButton>
      {state.error && <span role="alert" className="text-caption text-destructive">{state.error}</span>}
    </form>
  );
}
