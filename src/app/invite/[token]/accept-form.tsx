"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { acceptInviteAction, createAccountAndAcceptAction } from "./actions";

export function AcceptForm({ token }: { token: string }) {
  const [state, action] = useActionState<ActionState, FormData>(acceptInviteAction, {});
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <SubmitButton pendingText="Joining…">Accept invitation</SubmitButton>
    </form>
  );
}

export function CreateAccountForm({ token, email }: { token: string; email: string }) {
  const [state, action] = useActionState<ActionState, FormData>(createAccountAndAcceptAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <Field label="Email" htmlFor="invite-email" hint="Your account uses the email this invitation was sent to.">
        <Input id="invite-email" value={email} readOnly disabled />
      </Field>
      <Field label="Your name" htmlFor="fullName" error={fe.fullName}>
        <Input id="fullName" name="fullName" autoComplete="name" required />
      </Field>
      <Field label="Choose a password" htmlFor="password" hint="At least 10 characters." error={fe.password}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
      </Field>
      <FormMessage state={state} />
      <SubmitButton pendingText="Creating your account…">Create account and join</SubmitButton>
    </form>
  );
}
