"use client";

import { useActionState, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import {
  AI_TASK_LABELS, AI_TASKS, LEAD_SOURCES, STEP_LABELS, STEP_TYPES, TRIGGER_FILTER, TRIGGER_LABELS, TRIGGERS, WAIT_CHOICES, waitLabel,
  type AutomationInput, type Step, type StepType, type Trigger,
} from "@/lib/automations";
import { addRecipeAction, deleteAutomationAction, saveAutomationAction, setEnabledAction, stopRunAction } from "./actions";

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-card px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-60";

type Options = { stages: { id: string; name: string }[]; services: { id: string; name: string }[]; hasReviewUrl: boolean };

const SOURCE_LABELS: Record<(typeof LEAD_SOURCES)[number], string> = {
  manual: "Added by hand", website: "Website", phone: "Phone", referral: "Referral", import: "Import", other: "Other",
};

function newStep(type: StepType, stages: Options["stages"]): Step {
  switch (type) {
    case "wait": return { type, minutes: 1440 };
    case "text": return { type, body: "Hi {first_name}, " };
    case "task": return { type, title: "Follow up with {first_name}", due_days: 0 };
    case "tag": return { type, tag: "" };
    case "stage": return { type, stage_id: stages[0]?.id ?? "" };
    case "ai": return { type, task: "follow_up", instructions: "" };
  }
}

/** Builder for one automation: trigger, optional filter, ordered steps. */
export function AutomationBuilder({ slug, id, initial, options, editable }: { slug: string; id?: string; initial: AutomationInput; options: Options; editable: boolean }) {
  const [a, setA] = useState<AutomationInput>(initial);
  const [dirty, setDirty] = useState(false);
  const [addType, setAddType] = useState<StepType>("text");
  const [state, action] = useActionState<ActionState, FormData>(async (prev, form) => {
    const r = await saveAutomationAction(prev, form);
    if (r.ok) setDirty(false);
    return r;
  }, {});

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (next: AutomationInput) => { setA(next); setDirty(true); };
  const setStep = (i: number, s: Step) => set({ ...a, steps: a.steps.map((x, j) => (j === i ? s : x)) });
  const move = (i: number, j: number) => {
    if (j < 0 || j >= a.steps.length) return;
    const next = [...a.steps];
    [next[i], next[j]] = [next[j], next[i]];
    set({ ...a, steps: next });
  };
  const filterKind = TRIGGER_FILTER[a.trigger];
  const usesReviewLink = a.steps.some((s) => s.type === "text" && s.body.includes("{review_link}"));

  return (
    <form action={action} className="grid gap-6" noValidate>
      <input type="hidden" name="slug" value={slug} />
      {id && <input type="hidden" name="id" value={id} />}
      <input type="hidden" name="automation" value={JSON.stringify(a)} />
      <fieldset disabled={!editable} className="grid gap-6">
        <div className="grid gap-1.5">
          <Label htmlFor="a-name">Name</Label>
          <Input id="a-name" value={a.name} maxLength={120} onChange={(e) => set({ ...a, name: e.target.value })} />
        </div>

        <section aria-labelledby="when" className="grid gap-4 rounded-lg border p-4">
          <h2 id="when" className="text-heading">When</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="a-trigger">This happens</Label>
              <select id="a-trigger" className={selectClass} value={a.trigger} onChange={(e) => set({ ...a, trigger: e.target.value as Trigger, filter: {} })}>
                {TRIGGERS.map((t) => <option key={t} value={t}>{TRIGGER_LABELS[t]}</option>)}
              </select>
            </div>
            {filterKind === "source" && (
              <div className="grid gap-1.5">
                <Label htmlFor="a-source">Only for leads from</Label>
                <select id="a-source" className={selectClass} value={a.filter.source ?? ""} onChange={(e) => set({ ...a, filter: e.target.value ? { source: e.target.value as (typeof LEAD_SOURCES)[number] } : {} })}>
                  <option value="">Any source</option>
                  {LEAD_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}
                </select>
              </div>
            )}
            {filterKind === "stage" && (
              <div className="grid gap-1.5">
                <Label htmlFor="a-stage">Stage</Label>
                <select id="a-stage" className={selectClass} value={a.filter.stage_id ?? ""} onChange={(e) => set({ ...a, filter: e.target.value ? { stage_id: e.target.value } : {} })}>
                  <option value="">Any stage</option>
                  {options.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            )}
            {filterKind === "service" && (
              <div className="grid gap-1.5">
                <Label htmlFor="a-service">Only for</Label>
                <select id="a-service" className={selectClass} value={a.filter.service_id ?? ""} onChange={(e) => set({ ...a, filter: e.target.value ? { service_id: e.target.value } : {} })}>
                  <option value="">Any service</option>
                  {options.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            )}
          </div>
        </section>

        <section aria-labelledby="then" className="grid gap-4 rounded-lg border p-4">
          <h2 id="then" className="text-heading">Then</h2>
          <ol className="grid gap-3">
            {a.steps.map((s, i) => (
              <li key={i} className="grid gap-3 rounded-md border bg-card p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex-1 font-medium">{i + 1}. {STEP_LABELS[s.type]}</span>
                  {editable && (
                    <div className="flex items-center gap-1">
                      <Button type="button" size="icon" variant="ghost" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="size-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" aria-label={`Move step ${i + 1} down`} disabled={i === a.steps.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="size-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" aria-label={`Delete step ${i + 1}`} onClick={() => set({ ...a, steps: a.steps.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Button>
                    </div>
                  )}
                </div>
                <StepFields step={s} index={i} options={options} onChange={(x) => setStep(i, x)} />
              </li>
            ))}
          </ol>
          {a.steps.length === 0 && <p className="text-body text-muted-foreground">Add the first step below.</p>}
          {editable && a.steps.length < 20 && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid min-w-52 gap-1.5">
                <Label htmlFor="add-step">Add a step</Label>
                <select id="add-step" className={selectClass} value={addType} onChange={(e) => setAddType(e.target.value as StepType)}>
                  {STEP_TYPES.map((t) => <option key={t} value={t} disabled={t === "stage" && options.stages.length === 0}>{STEP_LABELS[t]}</option>)}
                </select>
              </div>
              <Button type="button" variant="outline" onClick={() => set({ ...a, steps: [...a.steps, newStep(addType, options.stages)] })}><Plus className="size-4" /> Add step</Button>
            </div>
          )}
          <p className="text-caption text-muted-foreground">
            Texts can use {"{first_name}"}, {"{name}"}, {"{business}"}, {"{review_link}"}, and for appointments {"{service}"}, {"{date}"} and {"{time}"}.
            Texts only go to customers who agreed to texts, and never after they reply STOP.
          </p>
          {usesReviewLink && !options.hasReviewUrl && (
            <p role="alert" className="text-label text-warning">Add your review link in Settings, or texts that use {"{review_link}"} will be skipped.</p>
          )}
        </section>
      </fieldset>
      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingText="Saving…" disabled={Boolean(id) && !dirty}>{id ? "Save changes" : "Create automation"}</SubmitButton>
          {dirty && id ? <span className="text-label text-warning">Unsaved changes</span> : <FormMessage state={state} />}
          {dirty && state.error && <FormMessage state={state} />}
        </div>
      )}
    </form>
  );
}

function StepFields({ step, index, options, onChange }: { step: Step; index: number; options: Options; onChange: (s: Step) => void }) {
  const id = `s${index}`;
  switch (step.type) {
    case "wait": {
      const known = WAIT_CHOICES.some((w) => w.minutes === step.minutes);
      return (
        <div className="grid max-w-xs gap-1.5">
          <Label htmlFor={`${id}-wait`}>Wait for</Label>
          <select id={`${id}-wait`} className={selectClass} value={step.minutes} onChange={(e) => onChange({ ...step, minutes: Number(e.target.value) })}>
            {!known && <option value={step.minutes}>{waitLabel(step.minutes)}</option>}
            {WAIT_CHOICES.map((w) => <option key={w.minutes} value={w.minutes}>{w.label}</option>)}
          </select>
        </div>
      );
    }
    case "text":
      return (
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-body`}>Text to the customer</Label>
          <Textarea id={`${id}-body`} rows={3} maxLength={640} value={step.body} onChange={(e) => onChange({ ...step, body: e.target.value })} />
          <span className="justify-self-end text-caption text-muted-foreground">{step.body.length}/640</span>
        </div>
      );
    case "task":
      return (
        <div className="grid gap-4 md:grid-cols-[1fr_12rem]">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-title`}>Task</Label>
            <Input id={`${id}-title`} maxLength={200} value={step.title} onChange={(e) => onChange({ ...step, title: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-due`}>Due</Label>
            <select id={`${id}-due`} className={selectClass} value={step.due_days} onChange={(e) => onChange({ ...step, due_days: Number(e.target.value) })}>
              {[0, 1, 2, 3, 7, 14].map((d) => <option key={d} value={d}>{d === 0 ? "Today" : d === 1 ? "Tomorrow" : `In ${d} days`}</option>)}
            </select>
          </div>
        </div>
      );
    case "tag":
      return (
        <div className="grid max-w-xs gap-1.5">
          <Label htmlFor={`${id}-tag`}>Tag</Label>
          <Input id={`${id}-tag`} maxLength={40} value={step.tag} onChange={(e) => onChange({ ...step, tag: e.target.value })} placeholder="repeat customer" />
        </div>
      );
    case "stage":
      return (
        <div className="grid max-w-xs gap-1.5">
          <Label htmlFor={`${id}-stage`}>Move to</Label>
          <select id={`${id}-stage`} className={selectClass} value={step.stage_id} onChange={(e) => onChange({ ...step, stage_id: e.target.value })}>
            {options.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      );
    case "ai":
      return (
        <div className="grid gap-4">
          <div className="grid max-w-md gap-1.5">
            <Label htmlFor={`${id}-ai`}>What AI should do</Label>
            <select id={`${id}-ai`} className={selectClass} value={step.task} onChange={(e) => onChange({ ...step, task: e.target.value as typeof step.task })}>
              {AI_TASKS.map((t) => <option key={t} value={t}>{AI_TASK_LABELS[t].label}</option>)}
            </select>
            <span className="text-caption text-muted-foreground">{AI_TASK_LABELS[step.task].help}</span>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-instr`}>Extra instructions (optional)</Label>
            <Textarea id={`${id}-instr`} rows={2} maxLength={300} value={step.instructions} placeholder="Mention our free estimate. Keep it short."
              onChange={(e) => onChange({ ...step, instructions: e.target.value })} />
            <span className="text-caption text-muted-foreground">
              AI only suggests. Your AI settings decide whether its suggestions wait for approval. Each run uses about half a credit, and it skips if credits run out.
            </span>
          </div>
        </div>
      );
  }
}

function SmallAction({ action, values, label, pendingText, variant = "outline", confirm }: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>;
  values: Record<string, string>;
  label: string;
  pendingText?: string;
  variant?: React.ComponentProps<typeof SubmitButton>["variant"];
  confirm?: string;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(action, {});
  return (
    <form action={formAction} onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }} className="flex flex-wrap items-center gap-2">
      {Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <SubmitButton variant={variant} size="sm" pendingText={pendingText}>{label}</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function EnableButton({ slug, id, enabled }: { slug: string; id: string; enabled: boolean }) {
  return <SmallAction action={setEnabledAction} values={{ slug, id, enabled: String(!enabled) }} label={enabled ? "Turn off" : "Turn on"} pendingText="Saving…" variant={enabled ? "outline" : "default"} />;
}

export function DeleteAutomationButton({ slug, id, name }: { slug: string; id: string; name: string }) {
  return <SmallAction action={deleteAutomationAction} values={{ slug, id }} label="Delete" pendingText="Deleting…" confirm={`Delete "${name}"? Runs that are waiting will stop.`} />;
}

export function RecipeButton({ slug, recipe }: { slug: string; recipe: string }) {
  return <SmallAction action={addRecipeAction} values={{ slug, recipe }} label="Use this" pendingText="Adding…" />;
}

export function StopRunButton({ slug, runId }: { slug: string; runId: string }) {
  return <SmallAction action={stopRunAction} values={{ slug, runId }} label="Stop" pendingText="Stopping…" />;
}
