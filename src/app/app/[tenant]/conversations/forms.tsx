"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { draftReplyAction } from "../ai/actions";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { adminSetAccountAction, saveChoicesAction, sendTextAction } from "./actions";

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-card px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25";

/** Rough segment count, like the database's, so people see when a text gets long. */
function segments(text: string) {
  if (!text) return 0;
  const ascii = /^[\x00-\x7F]*$/.test(text);
  const [one, part] = ascii ? [160, 153] : [70, 67];
  return text.length <= one ? 1 : Math.ceil(text.length / part);
}

export function ReplyForm({ slug, conversationId, phone, disabled, aiDraft }: { slug: string; conversationId?: string; phone?: string; disabled?: boolean; aiDraft?: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(sendTextAction, {});
  const [text, setText] = useState("");
  const [drafting, startDraft] = useTransition();
  const [draftNote, setDraftNote] = useState<ActionState>({});
  const draft = () =>
    startDraft(async () => {
      const f = new FormData();
      f.set("slug", slug);
      f.set("conversationId", conversationId ?? "");
      f.set("click", crypto.randomUUID());
      const r = await draftReplyAction({}, f);
      if (r.draft) {
        setText(r.draft.reply);
        const notes = [...(r.draft.needsPerson ? ["Check this one carefully: the customer asked something AI couldn't answer from your details."] : []), ...r.draft.warnings];
        setDraftNote(notes.length ? { error: notes.join(" ") } : { message: "Draft ready. Edit it, then send." });
      } else setDraftNote({ error: r.error ?? "AI couldn't write a draft." });
    });
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) {
      ref.current?.reset();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the counter with the form
      setText("");
    }
  }, [state]);
  const n = segments(text);
  return (
    <form ref={ref} action={action} className="grid gap-2">
      <input type="hidden" name="slug" value={slug} />
      {conversationId && <input type="hidden" name="conversationId" value={conversationId} />}
      {phone && <input type="hidden" name="phone" value={phone} />}
      <label htmlFor="reply-body" className="sr-only">Message</label>
      <Textarea
        id="reply-body"
        name="body"
        rows={3}
        maxLength={1600}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={disabled}
        aria-invalid={!!state.fieldErrors?.body}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) ref.current?.requestSubmit();
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingText="Sending…" disabled={disabled || !text.trim()}>
          <Send className="size-4" aria-hidden /> Send text
        </SubmitButton>
        {aiDraft && conversationId && (
          <Button type="button" variant="outline" onClick={draft} disabled={disabled || drafting} aria-busy={drafting}>
            <Sparkles className="size-4" aria-hidden /> {drafting ? "Drafting…" : "Draft with AI"}
          </Button>
        )}
        {aiDraft && conversationId && !drafting && (
          <span className="text-caption text-muted-foreground">Under 1 credit</span>
        )}
        <span className="text-caption text-muted-foreground tabular-nums">
          {text.length}/1600{n > 1 ? ` · ${n} texts` : ""}
        </span>
      </div>
      <FormMessage state={state} />
      {aiDraft && <FormMessage state={draftNote} />}
    </form>
  );
}

export function NewTextForm({ slug, defaultPhone }: { slug: string; defaultPhone?: string }) {
  const [state, action] = useActionState<ActionState, FormData>(sendTextAction, {});
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="slug" value={slug} />
      <Field label="To (mobile number)" htmlFor="new-to">
        <Input id="new-to" name="phone" type="tel" inputMode="tel" defaultValue={defaultPhone} autoComplete="off" className="max-w-xs" />
      </Field>
      <Field label="Message" htmlFor="new-body" error={state.fieldErrors?.body}>
        <Textarea id="new-body" name="body" rows={3} maxLength={1600} />
      </Field>
      <div><SubmitButton pendingText="Sending…"><Send className="size-4" aria-hidden /> Send text</SubmitButton></div>
      <FormMessage state={state} />
    </form>
  );
}

export function ChoicesForm({ slug, v }: { slug: string; v: { send_confirmations: boolean; send_reminders: boolean; owner_alerts: boolean; owner_alert_phone: string | null } }) {
  const [state, action] = useActionState<ActionState, FormData>(saveChoicesAction, {});
  const box = (name: string, label: string, hint: string, checked: boolean) => (
    <label className="flex items-start gap-3">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-0.5 size-4 accent-primary" />
      <span className="grid gap-0.5">
        <span className="text-label font-medium">{label}</span>
        <span className="text-caption text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="slug" value={slug} />
      {box("send_confirmations", "Booking confirmations", "Texted right after someone books online, and when they change or cancel. Only to customers who ticked the box.", v.send_confirmations)}
      {box("send_reminders", "Day-before reminders", "Sent around 4 PM Mountain the day before, to customers who agreed to texts.", v.send_reminders)}
      {box("owner_alerts", "Alerts to me", "A text to the number below for each new online booking, change, and incoming text.", v.owner_alerts)}
      <Field label="Alert number" htmlFor="alert-phone" error={state.fieldErrors?.owner_alert_phone} hint="Your mobile">
        <Input id="alert-phone" name="owner_alert_phone" type="tel" inputMode="tel" defaultValue={v.owner_alert_phone ?? ""} className="max-w-xs" />
      </Field>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Saving…">Save texting settings</SubmitButton></div>
    </form>
  );
}

type AdminValues = {
  phone_number: string | null;
  twilio_subaccount_sid: string | null;
  messaging_service_sid: string | null;
  status: string;
  a2p_brand_status: string;
  a2p_campaign_status: string;
  monthly_limit: number;
};

export function AdminAccountForm({ slug, v }: { slug: string; v: AdminValues | null }) {
  const [state, action] = useActionState<ActionState, FormData>(adminSetAccountAction, {});
  const fe = state.fieldErrors ?? {};
  const reg = (name: string, label: string, value: string) => (
    <Field label={label} htmlFor={`adm-${name}`}>
      <select id={`adm-${name}`} name={name} defaultValue={value} className={selectClass}>
        <option value="not_started">Not started</option>
        <option value="pending">Pending review</option>
        <option value="approved">Approved</option>
        <option value="failed">Rejected</option>
      </select>
    </Field>
  );
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Texting number" htmlFor="adm-phone" error={fe.phone} hint="The Twilio number for this business">
          <Input id="adm-phone" name="phone" type="tel" defaultValue={v?.phone_number ?? ""} autoComplete="off" />
        </Field>
        <Field label="Status" htmlFor="adm-status">
          <select id="adm-status" name="status" defaultValue={v?.status ?? "pending"} className={selectClass}>
            <option value="pending">Pending (nothing sends)</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </Field>
        <Field label="Twilio subaccount SID" htmlFor="adm-sub" error={fe.subaccountSid} hint="Optional. Leave empty to use the main account.">
          <Input id="adm-sub" name="subaccountSid" defaultValue={v?.twilio_subaccount_sid ?? ""} autoComplete="off" />
        </Field>
        <Field label="Messaging service SID" htmlFor="adm-mg" error={fe.messagingServiceSid} hint="Optional. MG…, the one linked to the A2P campaign.">
          <Input id="adm-mg" name="messagingServiceSid" defaultValue={v?.messaging_service_sid ?? ""} autoComplete="off" />
        </Field>
        {reg("brand", "A2P brand", v?.a2p_brand_status ?? "not_started")}
        {reg("campaign", "A2P campaign", v?.a2p_campaign_status ?? "not_started")}
        <Field label="Monthly text limit" htmlFor="adm-limit" error={fe.monthlyLimit}>
          <Input id="adm-limit" name="monthlyLimit" type="number" min={0} max={100000} defaultValue={v?.monthly_limit ?? 1000} />
        </Field>
      </div>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Saving…">Save texting account</SubmitButton></div>
    </form>
  );
}
