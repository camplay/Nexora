"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { changeRoleAction, inviteStaffAction, removeMemberAction, saveBusinessAction, setAiEnabledAction, saveNotificationPrefsAction } from "./actions";

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-60";

export function BusinessForm({ slug, name, profile, editable }: { slug: string; name: string; profile: Record<string, string | null> | null; editable: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(saveBusinessAction, {});
  const fe = state.fieldErrors ?? {};
  const v = (k: string) => profile?.[k] ?? "";
  const fields: [string, string, string?][] = [
    ["legal_name", "Legal name"],
    ["phone", "Phone", "tel"],
    ["email", "Email", "email"],
    ["website_url", "Current website", "url"],
    ["address_line1", "Street address"],
    ["address_line2", "Address line 2"],
    ["city", "City"],
    ["region", "State"],
    ["postal_code", "ZIP code"],
  ];
  return (
    <form action={action} className="grid gap-5" noValidate>
      <input type="hidden" name="slug" value={slug} />
      <fieldset disabled={!editable} className="grid gap-5 md:grid-cols-2">
        <Field label="Business name" htmlFor="name" error={fe.name}>
          <Input id="name" name="name" defaultValue={name} required />
        </Field>
        {fields.map(([key, label, type]) => (
          <Field key={key} label={label} htmlFor={key} error={fe[key]}>
            <Input id={key} name={key} type={type ?? "text"} defaultValue={v(key)} />
          </Field>
        ))}
        <Field
          label="Review link"
          htmlFor="review_url"
          error={fe.review_url}
          hint="Where customers leave you a review, usually your Google review link. Automations use it as {review_link}."
          className="md:col-span-2"
        >
          <Input id="review_url" name="review_url" type="url" defaultValue={v("review_url")} placeholder="https://g.page/r/…/review" />
        </Field>
      </fieldset>
      <FormMessage state={state} />
      {editable && <div><SubmitButton pendingText="Saving…">Save changes</SubmitButton></div>}
    </form>
  );
}

export function InviteStaffForm({ slug, canInviteOwner }: { slug: string; canInviteOwner: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(inviteStaffAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <Field label="Email" htmlFor="invite-email" error={fe.email}>
          <Input id="invite-email" name="email" type="email" autoComplete="off" required />
        </Field>
        <Field label="Role" htmlFor="invite-role">
          <select id="invite-role" name="role" className={selectClass} defaultValue="staff">
            {canInviteOwner && <option value="owner">Owner</option>}
            <option value="admin">Admin</option>
            <option value="staff">Staff</option>
            <option value="viewer">Viewer</option>
          </select>
        </Field>
      </div>
      <FormMessage state={state} />
      {state.link && (
        <div className="grid gap-1.5">
          <Input readOnly value={state.link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
          <p className="text-caption text-muted-foreground">The link works once, for that email address, for 7 days.</p>
        </div>
      )}
      <div><SubmitButton pendingText="Creating…">Invite teammate</SubmitButton></div>
    </form>
  );
}

export function MemberRoleControl({ slug, userId, role, canChange, label }: { slug: string; userId: string; role: string; canChange: boolean; label: string }) {
  const [state, action] = useActionState<ActionState, FormData>(changeRoleAction, {});
  if (!canChange) return <span>{label}</span>;
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="userId" value={userId} />
      <label htmlFor={`role-${userId}`} className="sr-only">Role</label>
      <select
        id={`role-${userId}`}
        name="role"
        defaultValue={role}
        className={selectClass + " w-32"}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        <option value="owner">Owner</option>
        <option value="admin">Admin</option>
        <option value="staff">Staff</option>
        <option value="viewer">Viewer</option>
      </select>
      {state.error && <span role="alert" className="text-caption text-destructive">{state.error}</span>}
    </form>
  );
}

export function RemoveMemberButton({ slug, userId, name }: { slug: string; userId: string; name: string }) {
  const [state, action] = useActionState<ActionState, FormData>(removeMemberAction, {});
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`Remove ${name} from this business? They will lose access right away.`)) e.preventDefault();
      }}
      className="flex items-center gap-2"
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="userId" value={userId} />
      <SubmitButton variant="ghost" size="sm" pendingText="Removing…">Remove {name}</SubmitButton>
      {state.error && <span role="alert" className="text-caption text-destructive">{state.error}</span>}
    </form>
  );
}

export function AiSwitchForm({ slug, enabled, canTurnOn }: { slug: string; enabled: boolean; canTurnOn: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(setAiEnabledAction, {});
  if (!enabled && !canTurnOn) return <p className="text-label text-muted-foreground">Only an owner can turn AI back on.</p>;
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
      <FormMessage state={state} />
      <div>
        <SubmitButton variant={enabled ? "outline" : "default"} pendingText="Saving…">{enabled ? "Turn AI off" : "Turn AI on"}</SubmitButton>
      </div>
    </form>
  );
}

/** Checkboxes for which notifications this person gets in the bell. */
export function NotificationPrefsForm({ slug, kinds, muted }: { slug: string; kinds: { key: string; label: string; help: string }[]; muted: string[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveNotificationPrefsAction, {});
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="slug" value={slug} />
      <fieldset className="grid gap-3">
        <legend className="sr-only">Notify me about</legend>
        {kinds.map((k) => (
          <label key={k.key} className="flex items-start gap-3">
            <input type="checkbox" name="on" value={k.key} defaultChecked={!muted.includes(k.key)} className="mt-1 size-4 accent-primary" />
            <span className="grid gap-0.5">
              <span className="text-label font-medium">{k.label}</span>
              <span className="text-caption text-muted-foreground">{k.help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <FormMessage state={state} />
      <div><SubmitButton variant="outline" pendingText="Saving…">Save notification choices</SubmitButton></div>
    </form>
  );
}
