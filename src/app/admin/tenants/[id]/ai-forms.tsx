"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { adjustAiCreditsAction, setAiDisabledAction, startAiPeriodAction } from "../../actions";

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40";

export function AiPeriodForm({ tenantId, plans, current }: { tenantId: string; plans: { key: string; name: string; credits: string }[]; current: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(startAiPeriodAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="tenantId" value={tenantId} />
      <Field label="Plan" htmlFor="ai-plan" error={fe.plan} hint="Starts a one-month allowance now. Unused allowance from the current month expires.">
        <select id="ai-plan" name="plan" className={selectClass} defaultValue={current ?? plans[0]?.key}>
          {plans.map((p) => <option key={p.key} value={p.key}>{p.name} · {p.credits} credits a month</option>)}
        </select>
      </Field>
      <FormMessage state={state} />
      <div><SubmitButton variant="outline" pendingText="Starting…">Start monthly allowance</SubmitButton></div>
    </form>
  );
}

export function AiAdjustForm({ tenantId }: { tenantId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(adjustAiCreditsAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="tenantId" value={tenantId} />
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <Field label="Credits" htmlFor="ai-credits" error={fe.credits} hint="Negative removes.">
          <Input id="ai-credits" name="credits" type="number" step="0.1" inputMode="decimal" required />
        </Field>
        <Field label="Reason" htmlFor="ai-reason" error={fe.reason} hint="Saved in the audit log.">
          <Input id="ai-reason" name="reason" required />
        </Field>
      </div>
      <FormMessage state={state} />
      <div><SubmitButton variant="outline" pendingText="Saving…">Adjust credits</SubmitButton></div>
    </form>
  );
}

export function AiSwitchForm({ tenantId, disabled, label }: { tenantId: string; disabled: boolean; label: string }) {
  const [state, action] = useActionState<ActionState, FormData>(setAiDisabledAction, {});
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="tenantId" value={tenantId} />
      <input type="hidden" name="disabled" value={disabled ? "false" : "true"} />
      {!disabled && (
        <Field label="Reason" htmlFor={`ai-off-reason-${tenantId}`} hint="Saved in the audit log.">
          <Input id={`ai-off-reason-${tenantId}`} name="reason" />
        </Field>
      )}
      <FormMessage state={state} />
      <div>
        <SubmitButton variant={disabled ? "default" : "destructive"} pendingText="Working…">
          {disabled ? `Turn AI back on ${label}` : `Turn AI off ${label}`}
        </SubmitButton>
      </div>
    </form>
  );
}
