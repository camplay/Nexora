"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Check, Trash2 } from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { CONTACT_SOURCES, formatMoney, formatPhone, NOTE_TYPE_LABELS, NOTE_TYPES, SOURCE_LABELS, STAGE_KIND_LABELS, STAGE_KINDS } from "@/lib/crm";
import { cn } from "@/lib/utils";
import {
  addNoteAction,
  addStageAction,
  createContactAction,
  createLeadAction,
  createTaskAction,
  deleteActivityAction,
  deleteContactAction,
  deleteLeadAction,
  deleteStageAction,
  deleteTaskAction,
  moveStageAction,
  toggleTaskAction,
  updateContactAction,
  updateLeadAction,
  updateStageAction,
} from "./actions";

export const selectClass =
  "h-10 w-full rounded-xl border border-input bg-card px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-60";

type Option = { id: string; name: string };

/** Clears a create form after it saves, so the next entry starts empty. */
function useResetOnSuccess(state: ActionState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return ref;
}

// ---------------------------------------------------------------- contacts

type ContactValues = { id: string; name: string; email: string | null; phone: string | null; address: string | null; source: string; tags: string[] };

export function ContactForm({ slug, contact, editable = true }: { slug: string; contact?: ContactValues; editable?: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(contact ? updateContactAction : createContactAction, {});
  const [withLead, setWithLead] = useState(true);
  const fe = state.fieldErrors ?? {};
  const p = contact ? `c-${contact.id}` : "new";
  return (
    <form action={action} className="grid gap-5" noValidate>
      <input type="hidden" name="slug" value={slug} />
      {contact && <input type="hidden" name="contactId" value={contact.id} />}
      <fieldset disabled={!editable} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor={`${p}-name`} error={fe.name} className="sm:col-span-2">
          <Input id={`${p}-name`} name="name" defaultValue={contact?.name} autoComplete="off" required aria-invalid={!!fe.name} />
        </Field>
        <Field label="Phone" htmlFor={`${p}-phone`} error={fe.phone}>
          <Input id={`${p}-phone`} name="phone" type="tel" inputMode="tel" defaultValue={formatPhone(contact?.phone)} autoComplete="off" aria-invalid={!!fe.phone} />
        </Field>
        <Field label="Email" htmlFor={`${p}-email`} error={fe.email}>
          <Input id={`${p}-email`} name="email" type="email" defaultValue={contact?.email ?? ""} autoComplete="off" aria-invalid={!!fe.email} />
        </Field>
        <Field label="Address" htmlFor={`${p}-address`} error={fe.address} className="sm:col-span-2">
          <Input id={`${p}-address`} name="address" defaultValue={contact?.address ?? ""} autoComplete="off" />
        </Field>
        <Field label="Where they came from" htmlFor={`${p}-source`}>
          <select id={`${p}-source`} name="source" defaultValue={contact?.source ?? "manual"} className={selectClass}>
            {CONTACT_SOURCES.map((s) => (
              <option key={s} value={s}>{SOURCE_LABELS[s]}</option>
            ))}
          </select>
        </Field>
        <Field label="Tags" htmlFor={`${p}-tags`} hint="Separate with commas, like: weekly mowing, vip" error={fe.tags}>
          <Input id={`${p}-tags`} name="tags" defaultValue={contact?.tags.join(", ") ?? ""} autoComplete="off" />
        </Field>
      </fieldset>
      {!contact && (
        <div className="grid gap-4 rounded-lg border bg-muted/30 p-4">
          <label className="flex items-center gap-2 text-label font-medium">
            <input type="checkbox" name="withLead" checked={withLead} onChange={(e) => setWithLead(e.target.checked)} className="size-4 accent-primary" />
            Add a lead to the pipeline for this person
          </label>
          {withLead && (
            <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
              <Field label="What's the job?" htmlFor="new-title" error={fe.title} hint="Like: Spring cleanup, front and back yard">
                <Input id="new-title" name="title" autoComplete="off" aria-invalid={!!fe.title} />
              </Field>
              <Field label="Estimated value" htmlFor="new-value" error={fe.value} hint="Optional, in dollars">
                <Input id="new-value" name="value" inputMode="decimal" autoComplete="off" aria-invalid={!!fe.value} />
              </Field>
            </div>
          )}
        </div>
      )}
      <FormMessage state={state} />
      {editable && (
        <div>
          <SubmitButton pendingText="Saving…">{contact ? "Save contact" : "Add contact"}</SubmitButton>
        </div>
      )}
    </form>
  );
}

export function DeleteContactButton({ slug, contactId, name }: { slug: string; contactId: string; name: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteContactAction, {});
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`Delete ${name}? Their leads, notes and follow-ups are deleted too. This can't be undone.`)) e.preventDefault();
      }}
      className="grid gap-2"
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="contactId" value={contactId} />
      <div>
        <SubmitButton variant="outline" pendingText="Deleting…">
          <Trash2 className="size-4" aria-hidden /> Delete {name}
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

// ---------------------------------------------------------------- leads

export function NewLeadForm({ slug, contactId, stages, members }: { slug: string; contactId: string; stages: Option[]; members: Option[] }) {
  const [state, action] = useActionState<ActionState, FormData>(createLeadAction, {});
  const ref = useResetOnSuccess(state);
  const fe = state.fieldErrors ?? {};
  return (
    <form ref={ref} action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="contactId" value={contactId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What's the job?" htmlFor="lead-title" error={fe.title} className="sm:col-span-2">
          <Input id="lead-title" name="title" autoComplete="off" aria-invalid={!!fe.title} />
        </Field>
        <Field label="Service" htmlFor="lead-service" hint="Optional">
          <Input id="lead-service" name="service" autoComplete="off" />
        </Field>
        <Field label="Estimated value" htmlFor="lead-value" error={fe.value} hint="Optional, in dollars">
          <Input id="lead-value" name="value" inputMode="decimal" autoComplete="off" />
        </Field>
        <Field label="Stage" htmlFor="lead-stage">
          <select id="lead-stage" name="stageId" className={selectClass} defaultValue={stages[0]?.id}>
            {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Assigned to" htmlFor="lead-assignee">
          <select id="lead-assignee" name="assignedTo" className={selectClass} defaultValue="">
            <option value="">Nobody yet</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
      </div>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Adding…">Add lead</SubmitButton></div>
    </form>
  );
}

type LeadValues = { id: string; contact_id: string; title: string; service: string | null; value_cents: number | null; stage_id: string; assigned_to: string | null };

export function LeadEditForm({ slug, lead, stages, members, canDelete }: { slug: string; lead: LeadValues; stages: Option[]; members: Option[]; canDelete: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(updateLeadAction, {});
  const [delState, delAction] = useActionState<ActionState, FormData>(deleteLeadAction, {});
  const fe = state.fieldErrors ?? {};
  const p = `l-${lead.id}`;
  return (
    <div className="grid gap-4">
      <form action={action} className="grid gap-4" noValidate>
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="leadId" value={lead.id} />
        <input type="hidden" name="contactId" value={lead.contact_id} />
        <input type="hidden" name="currentStageId" value={lead.stage_id} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Job" htmlFor={`${p}-title`} error={fe.title} className="sm:col-span-2">
            <Input id={`${p}-title`} name="title" defaultValue={lead.title} autoComplete="off" />
          </Field>
          <Field label="Service" htmlFor={`${p}-service`}>
            <Input id={`${p}-service`} name="service" defaultValue={lead.service ?? ""} autoComplete="off" />
          </Field>
          <Field label="Estimated value" htmlFor={`${p}-value`} error={fe.value}>
            <Input id={`${p}-value`} name="value" inputMode="decimal" defaultValue={lead.value_cents == null ? "" : formatMoney(lead.value_cents).replace("$", "")} autoComplete="off" />
          </Field>
          <Field label="Stage" htmlFor={`${p}-stage`}>
            <select id={`${p}-stage`} name="stageId" className={selectClass} defaultValue={lead.stage_id}>
              {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Assigned to" htmlFor={`${p}-assignee`}>
            <select id={`${p}-assignee`} name="assignedTo" className={selectClass} defaultValue={lead.assigned_to ?? ""}>
              <option value="">Nobody yet</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
        </div>
        <FormMessage state={state} />
        <div><SubmitButton pendingText="Saving…">Save lead</SubmitButton></div>
      </form>
      {canDelete && (
        <form
          action={delAction}
          onSubmit={(e) => {
            if (!window.confirm(`Delete the lead “${lead.title}”? The contact and their notes stay.`)) e.preventDefault();
          }}
          className="grid gap-2 border-t pt-4"
        >
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="leadId" value={lead.id} />
          <div><SubmitButton variant="ghost" size="sm" pendingText="Deleting…"><Trash2 className="size-4" aria-hidden /> Delete this lead</SubmitButton></div>
          <FormMessage state={delState} />
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- timeline

export function NoteForm({ slug, contactId }: { slug: string; contactId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addNoteAction, {});
  const ref = useResetOnSuccess(state);
  const fe = state.fieldErrors ?? {};
  return (
    <form ref={ref} action={action} className="grid gap-3" noValidate>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="contactId" value={contactId} />
      <Field label="Add to the timeline" htmlFor="note-body" error={fe.body}>
        <Textarea id="note-body" name="body" rows={3} maxLength={5000} aria-invalid={!!fe.body} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="note-type" className="sr-only">Type</label>
        <select id="note-type" name="type" defaultValue="note" className={cn(selectClass, "w-36")}>
          {NOTE_TYPES.map((t) => <option key={t} value={t}>{NOTE_TYPE_LABELS[t]}</option>)}
        </select>
        <SubmitButton pendingText="Saving…">Save</SubmitButton>
        {state.error && <FormMessage state={state} />}
      </div>
    </form>
  );
}

export function DeleteActivityButton({ slug, contactId, activityId }: { slug: string; contactId: string; activityId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteActivityAction, {});
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("Delete this note?")) e.preventDefault();
      }}
      className="flex items-center gap-2"
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="contactId" value={contactId} />
      <input type="hidden" name="activityId" value={activityId} />
      <SubmitButton variant="ghost" size="icon-sm" ariaLabel="Delete note" title="Delete note">
        <Trash2 className="size-4" aria-hidden />
      </SubmitButton>
      {state.error && <span role="alert" className="text-caption text-destructive">{state.error}</span>}
    </form>
  );
}

// ---------------------------------------------------------------- tasks

export function TaskForm({ slug, contactId, members, contacts }: { slug: string; contactId?: string; members: Option[]; contacts?: Option[] }) {
  const [state, action] = useActionState<ActionState, FormData>(createTaskAction, {});
  const ref = useResetOnSuccess(state);
  const fe = state.fieldErrors ?? {};
  const p = contactId ? `t-${contactId}` : "t-new";
  return (
    <form ref={ref} action={action} className="grid gap-3" noValidate>
      <input type="hidden" name="slug" value={slug} />
      {contactId && <input type="hidden" name="contactId" value={contactId} />}
      <Field label="Follow-up" htmlFor={`${p}-title`} error={fe.title}>
        <Input id={`${p}-title`} name="title" autoComplete="off" aria-invalid={!!fe.title} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Due" htmlFor={`${p}-due`} error={fe.due}>
          <Input id={`${p}-due`} name="due" type="date" />
        </Field>
        <Field label="For" htmlFor={`${p}-assignee`}>
          <select id={`${p}-assignee`} name="assignedTo" className={selectClass} defaultValue="">
            <option value="">Anyone</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        {contacts && (
          <Field label="About" htmlFor={`${p}-contact`} className="sm:col-span-2">
            <select id={`${p}-contact`} name="contactId" className={selectClass} defaultValue="">
              <option value="">No contact</option>
              {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
      </div>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Adding…">Add follow-up</SubmitButton></div>
    </form>
  );
}

export function TaskToggle({ slug, taskId, done, title }: { slug: string; taskId: string; done: boolean; title: string }) {
  const [state, action] = useActionState<ActionState, FormData>(toggleTaskAction, {});
  return (
    <form action={action} className="flex shrink-0 items-center">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="done" value={done ? "false" : "true"} />
      <SubmitButton
        variant="outline"
        size="icon-sm"
        ariaLabel={done ? `Mark “${title}” not done` : `Mark “${title}” done`}
        title={done ? "Mark not done" : "Mark done"}
      >
        <Check className={cn("size-4", done ? "opacity-100" : "opacity-0")} aria-hidden />
      </SubmitButton>
      {state.error && <span role="alert" className="ml-2 text-caption text-destructive">{state.error}</span>}
    </form>
  );
}

export function DeleteTaskButton({ slug, taskId, title }: { slug: string; taskId: string; title: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteTaskAction, {});
  return (
    <form action={action} className="flex items-center">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      <SubmitButton variant="ghost" size="icon-sm" ariaLabel={`Delete “${title}”`} title="Delete follow-up">
        <Trash2 className="size-4" aria-hidden />
      </SubmitButton>
      {state.error && <span role="alert" className="text-caption text-destructive">{state.error}</span>}
    </form>
  );
}

// ---------------------------------------------------------------- stage editor (admins)

type StageValues = { id: string; name: string; kind: "open" | "won" | "lost" };

export function StageRowForm({ slug, stage, first, last }: { slug: string; stage: StageValues; first: boolean; last: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(updateStageAction, {});
  const [moveState, moveAction] = useActionState<ActionState, FormData>(moveStageAction, {});
  const [delState, delAction] = useActionState<ActionState, FormData>(deleteStageAction, {});
  const err = state.error || moveState.error || delState.error;
  const p = `s-${stage.id}`;
  return (
    <li className="grid gap-2 border-b py-3 last:border-0">
      <div className="flex flex-wrap items-end gap-2">
        <form action={action} className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="stageId" value={stage.id} />
          <Field label="Stage name" htmlFor={`${p}-name`} className="min-w-40 flex-1">
            <Input id={`${p}-name`} name="name" defaultValue={stage.name} maxLength={60} />
          </Field>
          <Field label="Counts as" htmlFor={`${p}-kind`} className="w-32">
            <select id={`${p}-kind`} name="kind" defaultValue={stage.kind} className={selectClass}>
              {STAGE_KINDS.map((k) => <option key={k} value={k}>{STAGE_KIND_LABELS[k]}</option>)}
            </select>
          </Field>
          <SubmitButton variant="outline" pendingText="Saving…">Save</SubmitButton>
        </form>
        <form action={moveAction} className="flex gap-1">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="stageId" value={stage.id} />
          <button type="submit" name="direction" value="up" disabled={first} className="inline-flex size-9 items-center justify-center rounded-md border bg-card text-body shadow-xs hover:bg-muted disabled:opacity-40" aria-label={`Move ${stage.name} earlier`} title="Move earlier">↑</button>
          <button type="submit" name="direction" value="down" disabled={last} className="inline-flex size-9 items-center justify-center rounded-md border bg-card text-body shadow-xs hover:bg-muted disabled:opacity-40" aria-label={`Move ${stage.name} later`} title="Move later">↓</button>
        </form>
        <form
          action={delAction}
          onSubmit={(e) => {
            if (!window.confirm(`Delete the “${stage.name}” stage?`)) e.preventDefault();
          }}
        >
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="stageId" value={stage.id} />
          <SubmitButton variant="ghost" size="icon" ariaLabel={`Delete ${stage.name}`} title="Delete stage">
            <Trash2 className="size-4" aria-hidden />
          </SubmitButton>
        </form>
      </div>
      {err && <p role="alert" className="text-caption text-destructive">{err}</p>}
      {state.message && <p role="status" className="text-caption text-success">{state.message}</p>}
    </li>
  );
}

export function AddStageForm({ slug, pipelineId }: { slug: string; pipelineId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addStageAction, {});
  const ref = useResetOnSuccess(state);
  const fe = state.fieldErrors ?? {};
  return (
    <form ref={ref} action={action} className="grid gap-3" noValidate>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="pipelineId" value={pipelineId} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label="New stage" htmlFor="stage-new-name" error={fe.name} className="min-w-40 flex-1">
          <Input id="stage-new-name" name="name" maxLength={60} autoComplete="off" />
        </Field>
        <Field label="Counts as" htmlFor="stage-new-kind" className="w-32">
          <select id="stage-new-kind" name="kind" defaultValue="open" className={selectClass}>
            {STAGE_KINDS.map((k) => <option key={k} value={k}>{STAGE_KIND_LABELS[k]}</option>)}
          </select>
        </Field>
        <SubmitButton pendingText="Adding…">Add stage</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
