"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { INDUSTRIES, US_TIMEZONES } from "@/lib/options";
import { createTenantAction } from "../../actions";

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40";

const toSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);

export function NewTenantForm() {
  const [state, action] = useActionState<ActionState, FormData>(createTenantAction, {});
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const fe = state.fieldErrors ?? {};
  if (state.ok && state.link) {
    return (
      <div className="grid max-w-xl gap-3">
        <FormMessage state={state} />
        <Input readOnly value={state.link} aria-label="Owner invitation link" onFocus={(e) => e.currentTarget.select()} />
        <p className="text-caption text-muted-foreground">The link works once, for that email address, for 7 days.</p>
        <Link href={`/admin/tenants/${state.tenantId}`} className="text-label font-medium underline underline-offset-4">Go to the business</Link>
      </div>
    );
  }
  return (
    <form action={action} className="grid max-w-xl gap-5" noValidate>
      <Field label="Business name" htmlFor="name" error={fe.name}>
        <Input id="name" name="name" required onChange={(e) => !slugEdited && setSlug(toSlug(e.target.value))} />
      </Field>
      <Field label="Dashboard address" htmlFor="slug" hint="Used in their dashboard link: /app/your-address" error={fe.slug}>
        <Input id="slug" name="slug" required value={slug} onChange={(e) => { setSlugEdited(true); setSlug(e.target.value); }} />
      </Field>
      <Field label="Industry" htmlFor="industry" error={fe.industry}>
        <select id="industry" name="industry" className={selectClass} defaultValue="">
          <option value="">Choose an industry</option>
          {INDUSTRIES.map((i) => <option key={i} value={i}>{i}</option>)}
        </select>
      </Field>
      <Field label="Time zone" htmlFor="timezone" error={fe.timezone}>
        <select id="timezone" name="timezone" className={selectClass} defaultValue="America/Boise">
          {US_TIMEZONES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </Field>
      <Field label="Owner's email" htmlFor="ownerEmail" hint="Optional. Creates an owner invitation link you can send them." error={fe.ownerEmail}>
        <Input id="ownerEmail" name="ownerEmail" type="email" autoComplete="off" />
      </Field>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Creating…">Create business</SubmitButton></div>
    </form>
  );
}
