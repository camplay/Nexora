"use client";

import { useActionState, useState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { INDUSTRIES, US_TIMEZONES } from "@/lib/options";
import { deleteTenantAction, inviteMemberAction, setTenantStatusAction, startImpersonationAction, updateTenantAction } from "../../actions";

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40";

type Tenant = { id: string; name: string; industry: string | null; timezone: string; status: string };
type Profile = Record<string, string | null> | null;

export function EditTenantForm({ tenant, profile }: { tenant: Tenant; profile: Profile }) {
  const [state, action] = useActionState<ActionState, FormData>(updateTenantAction, {});
  const fe = state.fieldErrors ?? {};
  const v = (k: string) => profile?.[k] ?? "";
  return (
    <form action={action} className="grid gap-5" noValidate>
      <input type="hidden" name="tenantId" value={tenant.id} />
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Business name" htmlFor="name" error={fe.name}>
          <Input id="name" name="name" defaultValue={tenant.name} required />
        </Field>
        <Field label="Legal name" htmlFor="legal_name" error={fe.legal_name}>
          <Input id="legal_name" name="legal_name" defaultValue={v("legal_name")} />
        </Field>
        <Field label="Industry" htmlFor="industry">
          <select id="industry" name="industry" className={selectClass} defaultValue={tenant.industry ?? ""}>
            <option value="">Not set</option>
            {INDUSTRIES.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
        </Field>
        <Field label="Time zone" htmlFor="timezone">
          <select id="timezone" name="timezone" className={selectClass} defaultValue={tenant.timezone}>
            {US_TIMEZONES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Phone" htmlFor="phone" error={fe.phone}>
          <Input id="phone" name="phone" type="tel" defaultValue={v("phone")} />
        </Field>
        <Field label="Email" htmlFor="email" error={fe.email}>
          <Input id="email" name="email" type="email" defaultValue={v("email")} />
        </Field>
        <Field label="Current website" htmlFor="website_url" error={fe.website_url}>
          <Input id="website_url" name="website_url" type="url" placeholder="https://" defaultValue={v("website_url")} />
        </Field>
        <Field label="Street address" htmlFor="address_line1">
          <Input id="address_line1" name="address_line1" defaultValue={v("address_line1")} />
        </Field>
        <Field label="Address line 2" htmlFor="address_line2">
          <Input id="address_line2" name="address_line2" defaultValue={v("address_line2")} />
        </Field>
        <Field label="City" htmlFor="city">
          <Input id="city" name="city" defaultValue={v("city")} />
        </Field>
        <Field label="State" htmlFor="region">
          <Input id="region" name="region" defaultValue={v("region")} />
        </Field>
        <Field label="ZIP code" htmlFor="postal_code">
          <Input id="postal_code" name="postal_code" defaultValue={v("postal_code")} />
        </Field>
      </div>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Saving…">Save changes</SubmitButton></div>
    </form>
  );
}

export function StatusForm({ tenant }: { tenant: Tenant }) {
  const [state, action] = useActionState<ActionState, FormData>(setTenantStatusAction, {});
  const active = tenant.status === "active";
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="tenantId" value={tenant.id} />
      <input type="hidden" name="status" value={active ? "suspended" : "active"} />
      {active && (
        <Field label="Reason" htmlFor="reason" hint="Saved in the audit log. The business can still sign in and view data, but can't make changes.">
          <Textarea id="reason" name="reason" rows={2} />
        </Field>
      )}
      <FormMessage state={state} />
      <div>
        <SubmitButton variant={active ? "destructive" : "default"} pendingText="Working…">
          {active ? `Suspend ${tenant.name}` : `Reactivate ${tenant.name}`}
        </SubmitButton>
      </div>
    </form>
  );
}

export function InviteForm({ tenantId }: { tenantId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(inviteMemberAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="tenantId" value={tenantId} />
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <Field label="Email" htmlFor="invite-email" error={fe.email}>
          <Input id="invite-email" name="email" type="email" autoComplete="off" required />
        </Field>
        <Field label="Role" htmlFor="invite-role">
          <select id="invite-role" name="role" className={selectClass} defaultValue="owner">
            <option value="owner">Owner</option>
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
          <p className="text-caption text-muted-foreground">
            The link works once, for that email address, for 7 days. Automatic invite emails arrive with Resend in a later step.
          </p>
        </div>
      )}
      <div><SubmitButton pendingText="Creating…">Create invitation</SubmitButton></div>
    </form>
  );
}

export function ImpersonateForm({ tenant }: { tenant: Tenant }) {
  const [state, action] = useActionState<ActionState, FormData>(startImpersonationAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="tenantId" value={tenant.id} />
      <Field label="Reason for access" htmlFor="imp-reason" hint="Required. Access lasts 1 hour and everything you do is audited." error={fe.reason}>
        <Input id="imp-reason" name="reason" required />
      </Field>
      <FormMessage state={state} />
      <div><SubmitButton variant="outline" pendingText="Opening…">Open {tenant.name}&apos;s dashboard</SubmitButton></div>
    </form>
  );
}

/** Deletes the business for good after its address is typed. */
export function DeleteTenantForm({ tenant }: { tenant: { id: string; name: string; slug: string } }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteTenantAction, {});
  const [typed, setTyped] = useState("");
  const matches = typed.trim().toLowerCase() === tenant.slug;
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="tenantId" value={tenant.id} />
      <p className="text-label">
        Deletes {tenant.name} and everything in it: websites and domains, contacts, leads, bookings, texts, automations,
        AI credits and history, and uploaded images. Team members keep their Nexora sign-in but lose access. This can&apos;t be undone.
        To pause a business instead, suspend it.
      </p>
      <Field label={`Type ${tenant.slug} to confirm`} htmlFor="confirmSlug" error={state.fieldErrors?.confirmSlug}>
        <Input id="confirmSlug" name="confirmSlug" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      <FormMessage state={state} />
      <div>
        <SubmitButton variant="destructive" pendingText="Deleting…" disabled={!matches}>Delete business</SubmitButton>
      </div>
    </form>
  );
}
