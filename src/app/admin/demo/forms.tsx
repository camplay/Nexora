"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { loadDemoAction, removeDemoAction } from "./actions";

export function LoadDemoForm({ loaded }: { loaded: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(loadDemoAction, {});
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="mode" value={loaded ? "reset" : "load"} />
      <FormMessage state={state} />
      <div>
        <SubmitButton variant={loaded ? "outline" : "default"} pendingText={loaded ? "Resetting…" : "Loading…"}>
          {loaded ? "Reset demo data" : "Load demo data"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function RemoveDemoForm({ slug }: { slug: string }) {
  const [state, action] = useActionState<ActionState, FormData>(removeDemoAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <Field label={`Type ${slug} to confirm`} htmlFor="demo-confirm" error={fe.confirm}>
        <Input id="demo-confirm" name="confirm" autoComplete="off" spellCheck={false} className="max-w-xs" />
      </Field>
      <FormMessage state={state} />
      <div>
        <SubmitButton variant="destructive" pendingText="Removing…">Remove demo business</SubmitButton>
      </div>
    </form>
  );
}
