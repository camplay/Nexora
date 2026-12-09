"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MODE_HELP, MODE_LABELS, type AiMode } from "@/lib/ai-actions";
import { cn } from "@/lib/utils";
import {
  askAssistantAction, decideActionAction, deleteChatAction, deleteReportAction, nextStepAction, planDayAction, setActionModeAction,
  setCeilingAction, setFeatureAction, writeReportAction,
  type DayPlanState, type NextStepState,
} from "./actions";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-60";

const TABS = [
  { segment: "", label: "Home" },
  { segment: "assistant", label: "Assistant" },
  { segment: "approvals", label: "Approvals" },
  { segment: "insights", label: "Insights" },
  { segment: "activity", label: "Activity" },
  { segment: "usage", label: "Usage and credits" },
  { segment: "settings", label: "Settings" },
] as const;

/** Section tabs for the AI pages. */
export function AiTabs({ approvals }: { approvals?: number }) {
  const { tenant } = useParams<{ tenant: string }>();
  const pathname = usePathname();
  const base = `/app/${tenant}/ai`;
  return (
    <nav aria-label="AI sections" className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b px-1">
      {TABS.map((t) => {
        const href = t.segment ? `${base}/${t.segment}` : base;
        const active = t.segment === "assistant" || t.segment === "insights" ? pathname.startsWith(href) : pathname === href;
        return (
          <Link
            key={t.segment}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-label font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/40",
              active ? "border-highlight text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {t.segment === "approvals" && approvals ? (
              <span className="rounded-full bg-primary px-1.5 text-caption font-semibold text-primary-foreground">{approvals}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** Approve (optionally after editing the main text) or dismiss one AI action. */
export function DecideForm({
  slug, id, approveLabel, edit, canApprove,
}: {
  slug: string;
  id: string;
  approveLabel: string;
  edit?: { label: string; value: string; multiline: boolean; max: number };
  canApprove: boolean;
}) {
  const [state, action] = useActionState<ActionState, FormData>(decideActionAction, {});
  const [rejecting, setRejecting] = useState(false);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="decision" value={rejecting ? "reject" : "approve"} />
      {edit && canApprove && !rejecting && (
        <div className="grid gap-1.5">
          <Label htmlFor={`edit-${id}`}>{edit.label}</Label>
          {edit.multiline ? (
            <Textarea id={`edit-${id}`} name="edited" defaultValue={edit.value} maxLength={edit.max} rows={3} aria-invalid={!!state.fieldErrors?.edited} />
          ) : (
            <Input id={`edit-${id}`} name="edited" defaultValue={edit.value} maxLength={edit.max} aria-invalid={!!state.fieldErrors?.edited} />
          )}
        </div>
      )}
      {rejecting && (
        <div className="grid gap-1.5">
          <Label htmlFor={`reason-${id}`}>Why not? (optional)</Label>
          <Input id={`reason-${id}`} name="reason" maxLength={500} placeholder="e.g. Already called them" />
        </div>
      )}
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        {rejecting ? (
          <>
            <SubmitButton variant="outline" pendingText="Dismissing…">Dismiss</SubmitButton>
            <Button type="button" variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button>
          </>
        ) : (
          <>
            {canApprove && (
              <SubmitButton pendingText="Working…">{approveLabel}</SubmitButton>
            )}
            <Button type="button" variant="outline" onClick={() => setRejecting(true)}>Dismiss</Button>
          </>
        )}
      </div>
    </form>
  );
}

/** One action's mode (and daily limit, where it can be automatic). */
export function ActionModeForm({
  slug, type, mode, modes, limit, showLimit, disabled,
}: {
  slug: string;
  type: string;
  mode: AiMode;
  modes: readonly AiMode[];
  limit: number;
  showLimit: boolean;
  disabled: boolean;
}) {
  const [state, action] = useActionState<ActionState, FormData>(setActionModeAction, {});
  const [value, setValue] = useState<AiMode>(mode);
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,8rem)_auto] sm:items-end">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="type" value={type} />
      <div className="grid gap-1.5">
        <Label htmlFor={`mode-${type}`} className="sr-only sm:not-sr-only">Mode</Label>
        <select id={`mode-${type}`} name="mode" className={selectClass} value={value} onChange={(e) => setValue(e.target.value as AiMode)} disabled={disabled}>
          {modes.map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
        </select>
      </div>
      {showLimit && value === "autonomous" ? (
        <div className="grid gap-1.5">
          <Label htmlFor={`limit-${type}`}>Per day</Label>
          <Input id={`limit-${type}`} name="limit" type="number" min={1} max={10000} defaultValue={limit} disabled={disabled} aria-invalid={!!state.fieldErrors?.limit} />
        </div>
      ) : (
        <input type="hidden" name="limit" value="" />
      )}
      {!disabled && (
        <div className="flex items-center gap-3">
          <SubmitButton variant="outline" pendingText="Saving…">Save</SubmitButton>
          <FormMessage state={state} />
        </div>
      )}
    </form>
  );
}

/** The business-wide limit on how much AI may do by itself. */
export function CeilingForm({ slug, ceiling, canRaise, canEdit }: { slug: string; ceiling: AiMode; canRaise: boolean; canEdit: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(setCeilingAction, {});
  const [value, setValue] = useState<AiMode>(ceiling);
  const order: AiMode[] = ["off", "advisory", "approval", "autonomous"];
  const allowed = (m: AiMode) => canEdit && (canRaise || order.indexOf(m) <= order.indexOf(ceiling));
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="mode" value={value} />
      <div role="radiogroup" aria-label="Most AI may do" className="grid gap-2 sm:grid-cols-4">
        {order.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={value === m}
            disabled={!allowed(m)}
            onClick={() => setValue(m)}
            className={cn(
              "rounded-lg border p-3 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50",
              value === m ? "border-highlight bg-highlight-subtle" : "hover:bg-muted",
            )}
          >
            <span className="block text-label font-semibold">{MODE_LABELS[m]}</span>
            <span className="mt-0.5 block text-caption text-muted-foreground">{MODE_HELP[m]}</span>
          </button>
        ))}
      </div>
      {canEdit && (
        <div className="flex items-center gap-3">
          <SubmitButton disabled={value === ceiling} pendingText="Saving…">Save</SubmitButton>
          <FormMessage state={state} />
        </div>
      )}
    </form>
  );
}

/** Ask the assistant. Each submit gets its own id so a double click is one request. */
export function AskForm({ slug, thread, disabled }: { slug: string; thread?: string; disabled?: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(askAssistantAction, {});
  const [click, setClick] = useState(() => crypto.randomUUID());
  return (
    <form action={(f) => { action(f); setClick(crypto.randomUUID()); }} className="grid gap-2">
      <input type="hidden" name="slug" value={slug} />
      {thread && <input type="hidden" name="thread" value={thread} />}
      <input type="hidden" name="click" value={click} />
      <Label htmlFor="question" className="sr-only">Your question</Label>
      <Textarea
        id="question"
        name="question"
        rows={3}
        maxLength={2000}
        placeholder="e.g. Which leads haven't heard from us this week?"
        disabled={disabled}
        aria-invalid={!!state.fieldErrors?.question}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
        }}
      />
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton disabled={disabled} pendingText="Thinking… (up to a minute)">Ask</SubmitButton>
        <span className="text-caption text-muted-foreground">About 10 to 25 credits a question.</span>
      </div>
    </form>
  );
}

export function DeleteChatButton({ slug, thread }: { slug: string; thread: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteChatAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="thread" value={thread} />
      <SubmitButton variant="ghost" size="sm" pendingText="Deleting…">Delete chat</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

/** On/off switch for an automatic AI feature. */
export function FeatureSwitchForm({ slug, feature, enabled, disabled }: { slug: string; feature: string; enabled: boolean; disabled: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(setFeatureAction, {});
  return (
    <form action={action} className="flex items-center gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="feature" value={feature} />
      <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
      {!disabled && <SubmitButton variant={enabled ? "outline" : "default"} pendingText="Saving…">{enabled ? "Switch off" : "Switch on"}</SubmitButton>}
      <FormMessage state={state} />
    </form>
  );
}

/** "Suggest next step" for one customer, with the answer shown in place. */
export function NextStepCard({ slug, contactId }: { slug: string; contactId: string }) {
  const [state, action] = useActionState<NextStepState, FormData>(nextStepAction, {});
  const [click, setClick] = useState(() => crypto.randomUUID());
  const r = state.result;
  return (
    <div className="grid gap-3">
      {r && (
        <div className="grid gap-2 text-label">
          <p>{r.summary}</p>
          <p><span className="font-semibold">Next step:</span> {r.nextStep}</p>
          {r.message && (
            <div className="rounded-md border bg-muted/40 p-3">
              <p className="text-caption text-muted-foreground">Message you could send</p>
              <p className="whitespace-pre-wrap">{r.message}</p>
            </div>
          )}
          {r.proposed > 0 && (
            <p>
              AI suggested {r.proposed === 1 ? "1 action" : `${r.proposed} actions`}.{" "}
              <Link className="text-info-ink underline underline-offset-4" href={`/app/${slug}/ai`}>Review them</Link>
            </p>
          )}
        </div>
      )}
      <form action={(f) => { action(f); setClick(crypto.randomUUID()); }} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="contactId" value={contactId} />
        <input type="hidden" name="click" value={click} />
        <SubmitButton variant="outline" pendingText="Thinking…">{r ? "Ask again" : "Suggest next step"}</SubmitButton>
        <span className="text-caption text-muted-foreground">About 4 credits</span>
      </form>
      <FormMessage state={{ error: state.error }} />
    </div>
  );
}

/** "Get insights" / "Write a report" for the chosen period. Opens the result when done. */
export function WriteReportForm({ slug, days, kind, credits, label }: { slug: string; days: number; kind: "insights" | "report"; credits: string; label: string }) {
  const [state, action] = useActionState<ActionState, FormData>(writeReportAction, {});
  const [click, setClick] = useState(() => crypto.randomUUID());
  return (
    <form action={(f) => { action(f); setClick(crypto.randomUUID()); }} className="grid gap-1.5">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="days" value={days} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="click" value={click} />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant={kind === "insights" ? "default" : "outline"} pendingText="Writing…">{label}</SubmitButton>
        <span className="text-caption text-muted-foreground">{credits}</span>
      </div>
      <FormMessage state={{ error: state.error }} />
    </form>
  );
}

export function DeleteReportButton({ slug, id }: { slug: string; id: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteReportAction, {});
  const [confirming, setConfirming] = useState(false);
  if (!confirming) return <Button type="button" variant="ghost" onClick={() => setConfirming(true)}>Delete</Button>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={id} />
      <span className="text-label">Delete this report?</span>
      <SubmitButton variant="destructive" pendingText="Deleting…">Delete report</SubmitButton>
      <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>Keep it</Button>
      <FormMessage state={{ error: state.error }} />
    </form>
  );
}

/** "Plan my day": today's appointments, tasks and waiting leads, put in order by AI. */
export function PlanDayCard({ slug }: { slug: string }) {
  const [state, action] = useActionState<DayPlanState, FormData>(planDayAction, {});
  const [click, setClick] = useState(() => crypto.randomUUID());
  const p = state.plan;
  return (
    <div className="grid gap-3">
      {p && (
        <div className="grid gap-3 text-label">
          <p>{p.summary}</p>
          {p.steps.length > 0 && (
            <ol className="grid gap-1.5">
              {p.steps.map((s, i) => (
                <li key={i} className="grid grid-cols-[5.5rem_1fr] gap-2">
                  <span className="tabular-nums text-muted-foreground">{s.time || "Anytime"}</span>
                  <span>{s.href ? <Link href={s.href} className="text-info-ink underline underline-offset-4">{s.text}</Link> : s.text}</span>
                </li>
              ))}
            </ol>
          )}
          {p.warnings.length > 0 && (
            <ul className="grid gap-1 rounded-md border border-warning/40 bg-warning-subtle p-3">
              {p.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}
          {p.proposed > 0 && (
            <p>
              AI suggested {p.proposed === 1 ? "1 follow-up task" : `${p.proposed} follow-up tasks`}.{" "}
              <Link className="text-info-ink underline underline-offset-4" href={`/app/${slug}/ai/approvals`}>Review them</Link>
            </p>
          )}
        </div>
      )}
      <form action={(f) => { action(f); setClick(crypto.randomUUID()); }} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="click" value={click} />
        <SubmitButton variant="outline" pendingText="Planning…">{p ? "Plan again" : "Plan my day"}</SubmitButton>
        <span className="text-caption text-muted-foreground">About 1 credit</span>
      </form>
      <FormMessage state={{ error: state.error }} />
    </div>
  );
}

/** Opens the browser's print dialog (also "Save as PDF"). */
export function PrintButton() {
  return <Button type="button" variant="outline" onClick={() => window.print()}>Print or save as PDF</Button>;
}
