"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Check, Copy, Trash2 } from "lucide-react";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  CAMPAIGN_CHANNELS, CHANNEL_LABELS, GOAL_LABELS, GOALS, LINK_PRESETS, slugify, SPEND_CHANNELS, STATUS_LABELS, STATUSES,
  type CampaignStatus,
} from "@/lib/marketing/campaigns";
import {
  addLinkAction, addSpendAction, creditLeadAction, deleteCampaignAction, deleteLinkAction, deleteSpendAction, saveCampaignAction,
  saveSettingsAction, setCampaignStatusAction,
} from "./actions";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-card px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-60";

function useResetOnSuccess(state: ActionState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return ref;
}

type CampaignValues = {
  id: string; name: string; slug: string; goal: string; channel: string; status: CampaignStatus;
  starts_on: string | null; ends_on: string | null; budget_cents: number | null; notes: string | null;
};

export function CampaignForm({ tenant, campaign, editable = true }: { tenant: string; campaign?: CampaignValues; editable?: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(saveCampaignAction, {});
  const [name, setName] = useState(campaign?.name ?? "");
  const [slug, setSlug] = useState(campaign?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(!!campaign);
  const fe = state.fieldErrors ?? {};
  const p = campaign ? `c-${campaign.id}` : "new";
  return (
    <form action={action} className="grid gap-5" noValidate>
      <input type="hidden" name="slug_tenant" value={tenant} />
      {campaign && <input type="hidden" name="id" value={campaign.id} />}
      <fieldset disabled={!editable} className="grid gap-4 sm:grid-cols-2">
        <Field label="Campaign name" htmlFor={`${p}-name`} error={fe.name} className="sm:col-span-2">
          <Input
            id={`${p}-name`} name="name" value={name} autoComplete="off" required aria-invalid={!!fe.name}
            onChange={(e) => { setName(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value)); }}
          />
        </Field>
        <Field
          label="Name in links" htmlFor={`${p}-slug`} error={fe.slug}
          hint={campaign ? "Changing it stops old links from counting toward this campaign." : "Added to every link as utm_campaign. Lowercase, no spaces."}
        >
          <Input id={`${p}-slug`} name="slug" value={slug} autoComplete="off" onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} aria-invalid={!!fe.slug} />
        </Field>
        <Field label="Status" htmlFor={`${p}-status`}>
          <select id={`${p}-status`} name="status" defaultValue={campaign?.status ?? "active"} className={selectClass}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
        </Field>
        <Field label="Goal" htmlFor={`${p}-goal`}>
          <select id={`${p}-goal`} name="goal" defaultValue={campaign?.goal ?? "leads"} className={selectClass}>
            {GOALS.map((g) => <option key={g} value={g}>{GOAL_LABELS[g]}</option>)}
          </select>
        </Field>
        <Field label="Main channel" htmlFor={`${p}-channel`}>
          <select id={`${p}-channel`} name="channel" defaultValue={campaign?.channel ?? "paid_social"} className={selectClass}>
            {CAMPAIGN_CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>)}
          </select>
        </Field>
        <Field label="Starts" htmlFor={`${p}-starts`} error={fe.startsOn}>
          <Input id={`${p}-starts`} name="startsOn" type="date" defaultValue={campaign?.starts_on ?? ""} />
        </Field>
        <Field label="Ends" htmlFor={`${p}-ends`} error={fe.endsOn}>
          <Input id={`${p}-ends`} name="endsOn" type="date" defaultValue={campaign?.ends_on ?? ""} aria-invalid={!!fe.endsOn} />
        </Field>
        <Field label="Planned budget (optional)" htmlFor={`${p}-budget`} error={fe.budget} hint="For your own tracking. Nexora never charges it.">
          <Input id={`${p}-budget`} name="budget" inputMode="decimal" defaultValue={campaign?.budget_cents != null ? String(campaign.budget_cents / 100) : ""} aria-invalid={!!fe.budget} />
        </Field>
        <Field label="Notes" htmlFor={`${p}-notes`} error={fe.notes} className="sm:col-span-2">
          <Textarea id={`${p}-notes`} name="notes" rows={3} defaultValue={campaign?.notes ?? ""} />
        </Field>
      </fieldset>
      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingText="Saving...">{campaign ? "Save campaign" : "Create campaign"}</SubmitButton>
          <FormMessage state={state} />
        </div>
      )}
    </form>
  );
}

export function StatusButton({ tenant, id, status, label, variant = "outline" }: { tenant: string; id: string; status: CampaignStatus; label: string; variant?: "outline" | "default" }) {
  const [state, action] = useActionState<ActionState, FormData>(setCampaignStatusAction, {});
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="slug_tenant" value={tenant} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <SubmitButton variant={variant} size="sm" pendingText="Saving...">{label}</SubmitButton>
      {state.error && <FormMessage state={state} />}
    </form>
  );
}

export function DeleteCampaignButton({ tenant, id, name }: { tenant: string; id: string; name: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteCampaignAction, {});
  return (
    <form
      action={action}
      onSubmit={(e) => { if (!window.confirm(`Delete the campaign "${name}"? Its links stop being counted, and spend entered for it moves to its channel.`)) e.preventDefault(); }}
      className="inline-flex items-center gap-2"
    >
      <input type="hidden" name="slug_tenant" value={tenant} />
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="outline" size="sm" pendingText="Deleting...">Delete campaign &ldquo;{name}&rdquo;</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button" variant="outline" size="icon" aria-label={copied ? "Copied" : label} title={copied ? "Copied" : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          window.prompt("Copy this link:", text);
        }
      }}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
    </Button>
  );
}

export function LinkForm({ tenant, campaignId, defaultDestination }: { tenant: string; campaignId: string; defaultDestination: string }) {
  const [preset, setPreset] = useState(0);
  const [source, setSource] = useState<string>(LINK_PRESETS[0].source);
  const [medium, setMedium] = useState<string>(LINK_PRESETS[0].medium);
  const [label, setLabel] = useState<string>(LINK_PRESETS[0].label);
  const [state, action] = useActionState<ActionState, FormData>(async (prev, form) => {
    const r = await addLinkAction(prev, form);
    if (r.ok) {
      // The next link starts from the same preset again.
      const p = LINK_PRESETS[preset];
      setSource(p.source); setMedium(p.medium); setLabel(p.label);
    }
    return r;
  }, {});
  const ref = useResetOnSuccess(state);
  const fe = state.fieldErrors ?? {};
  return (
    <form ref={ref} action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="slug_tenant" value={tenant} />
      <input type="hidden" name="campaignId" value={campaignId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Where it's used" htmlFor="link-preset" hint="Fills in the tags so they match across campaigns.">
          <select
            id="link-preset" className={selectClass} value={preset}
            onChange={(e) => {
              const i = Number(e.target.value); setPreset(i);
              const p = LINK_PRESETS[i]; setSource(p.source); setMedium(p.medium); setLabel(p.label);
            }}
          >
            {LINK_PRESETS.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
          </select>
        </Field>
        <Field label="Link name" htmlFor="link-label" error={fe.label}>
          <Input id="link-label" name="label" value={label} onChange={(e) => setLabel(e.target.value)} autoComplete="off" aria-invalid={!!fe.label} />
        </Field>
        <Field label="Page it opens" htmlFor="link-destination" error={fe.destination} className="sm:col-span-2">
          <Input id="link-destination" name="destination" type="url" defaultValue={defaultDestination} autoComplete="off" aria-invalid={!!fe.destination} />
        </Field>
        <Field label="Source (utm_source)" htmlFor="link-source" error={fe.source}>
          <Input id="link-source" name="source" value={source} onChange={(e) => setSource(e.target.value)} autoComplete="off" aria-invalid={!!fe.source} />
        </Field>
        <Field label="Medium (utm_medium)" htmlFor="link-medium" error={fe.medium}>
          <Input id="link-medium" name="medium" value={medium} onChange={(e) => setMedium(e.target.value)} autoComplete="off" aria-invalid={!!fe.medium} />
        </Field>
        <Field label="Version (optional, utm_content)" htmlFor="link-content" error={fe.content} hint="To compare two ads, like blue-photo and red-photo.">
          <Input id="link-content" name="content" autoComplete="off" aria-invalid={!!fe.content} />
        </Field>
        <Field label="Keyword (optional, utm_term)" htmlFor="link-term" error={fe.term}>
          <Input id="link-term" name="term" autoComplete="off" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingText="Adding...">Add tracked link</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DeleteLinkButton({ tenant, id, label }: { tenant: string; id: string; label: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteLinkAction, {});
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="slug_tenant" value={tenant} />
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="ghost" size="icon" ariaLabel={`Delete link ${label}`} title={`Delete link ${label}`}>
        <Trash2 className="size-4" />
      </SubmitButton>
      {state.error && <FormMessage state={state} />}
    </form>
  );
}

export function SpendForm({ tenant, campaignId, defaultChannel, thisMonth }: { tenant: string; campaignId?: string; defaultChannel?: string; thisMonth: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addSpendAction, {});
  const ref = useResetOnSuccess(state);
  const fe = state.fieldErrors ?? {};
  const p = campaignId ? `sp-${campaignId}` : "sp";
  const channel = SPEND_CHANNELS.includes(defaultChannel as (typeof SPEND_CHANNELS)[number]) ? defaultChannel : "paid_social";
  return (
    <form ref={ref} action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="slug_tenant" value={tenant} />
      {campaignId && <input type="hidden" name="campaignId" value={campaignId} />}
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr_9rem]">
        <Field label="Month" htmlFor={`${p}-month`} error={fe.month}>
          <Input id={`${p}-month`} name="month" type="month" defaultValue={thisMonth} max={thisMonth} />
        </Field>
        <Field label="Channel" htmlFor={`${p}-channel`}>
          <select id={`${p}-channel`} name="channel" defaultValue={channel} className={selectClass}>
            {SPEND_CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>)}
          </select>
        </Field>
        <Field label="Amount ($)" htmlFor={`${p}-amount`} error={fe.amount}>
          <Input id={`${p}-amount`} name="amount" inputMode="decimal" aria-invalid={!!fe.amount} />
        </Field>
        <Field label="Note (optional)" htmlFor={`${p}-note`} className="sm:col-span-3" hint="Like: 500 door hangers, or the Facebook bill for November.">
          <Input id={`${p}-note`} name="note" autoComplete="off" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingText="Adding...">Add spend</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DeleteSpendButton({ tenant, id, label }: { tenant: string; id: string; label: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteSpendAction, {});
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="slug_tenant" value={tenant} />
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="ghost" size="icon" ariaLabel={`Delete ${label}`} title={`Delete ${label}`}>
        <Trash2 className="size-4" />
      </SubmitButton>
      {state.error && <FormMessage state={state} />}
    </form>
  );
}

export function SettingsForm({ tenant, windowDays, model }: { tenant: string; windowDays: number; model: "first" | "last" }) {
  const [state, action] = useActionState<ActionState, FormData>(saveSettingsAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="slug_tenant" value={tenant} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Give credit to" htmlFor="set-model">
          <select id="set-model" name="model" defaultValue={model} className={selectClass}>
            <option value="last">The last thing they clicked (last touch)</option>
            <option value="first">The first thing they clicked (first touch)</option>
          </select>
        </Field>
        <Field label="Count clicks from the last" htmlFor="set-window" error={fe.windowDays} hint="7 to 90 days before they became a lead.">
          <Input id="set-window" name="windowDays" type="number" min={7} max={90} defaultValue={windowDays} aria-invalid={!!fe.windowDays} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingText="Saving...">Save attribution settings</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function CreditLeadForm({ tenant, campaignId, leads }: { tenant: string; campaignId: string; leads: { value: string; label: string }[] }) {
  const [state, action] = useActionState<ActionState, FormData>(creditLeadAction, {});
  const ref = useResetOnSuccess(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <input type="hidden" name="slug_tenant" value={tenant} />
      <input type="hidden" name="campaignId" value={campaignId} />
      <Field label="Lead" htmlFor={`credit-${campaignId}`}>
        <select id={`credit-${campaignId}`} name="lead" className={selectClass} defaultValue="">
          <option value="" disabled>Pick a lead from the last 90 days</option>
          {leads.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
      </Field>
      <SubmitButton variant="outline" pendingText="Saving...">Credit to this campaign</SubmitButton>
      <div className="sm:col-span-2"><FormMessage state={state} /></div>
    </form>
  );
}
