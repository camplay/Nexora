"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { acceptInviteAction } from "./actions";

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
