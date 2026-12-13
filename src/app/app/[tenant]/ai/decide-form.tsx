"use client";

import { useActionState, useState } from "react";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { decideActionAction } from "./actions";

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
