import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { publicEnv, serverEnv } from "@/env";
import { createServiceRoleClient } from "@/server/db/admin";
import { formatLongDay, formatTimeInZone } from "@/lib/booking";
import { formatPhone } from "@/lib/crm";

/**
 * Text messages through Twilio. Every text goes through sms_queue() in the database first,
 * which checks opt-outs, consent and limits in one place and records the text. Only then is
 * it handed to Twilio. Until TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN are set, texts are
 * recorded as "simulated" (test mode) and nothing is sent.
 */

export type MessageKind = "manual" | "confirmation" | "reminder" | "change" | "owner_alert" | "auto_reply" | "automation";

export type SendResult = {
  messageId: string;
  conversationId: string;
  status: "queued" | "sent" | "failed" | "blocked" | "simulated";
  reason: string | null;
};

export function twilioConfigured() {
  const env = serverEnv();
  return !!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN);
}

/** The public base address Twilio calls back on. */
export function webhookBase() {
  return (serverEnv().TWILIO_MESSAGING_WEBHOOK_URL ?? publicEnv.NEXT_PUBLIC_SITE_URL).replace(/\/$/, "");
}

/**
 * Twilio's request signature: HMAC-SHA1 (keyed with the auth token) of the full URL followed
 * by every POST parameter name and value, sorted by name, then base64.
 * https://www.twilio.com/docs/usage/webhooks/webhooks-security
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>) {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

export function validTwilioSignature(url: string, params: Record<string, string>, signature: string | null) {
  const token = serverEnv().TWILIO_AUTH_TOKEN;
  if (!token || !signature) return false;
  const expected = Buffer.from(twilioSignature(token, url, params));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Queues a text (checks happen in the database), then sends it unless it was blocked. */
export async function sendSms(input: {
  tenantId: string;
  to: string;
  body: string;
  kind: MessageKind;
  appointmentId?: string | null;
  sentBy?: string | null;
}): Promise<SendResult> {
  const env = serverEnv();
  const simulate = !twilioConfigured();
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.rpc("sms_queue", {
    p_tenant: input.tenantId,
    p_to: input.to,
    p_body: input.body,
    p_kind: input.kind,
    p_appointment: input.appointmentId ?? null,
    p_sent_by: input.sentBy ?? null,
    p_simulate: simulate,
  });
  if (error) throw new Error(error.message.includes("invalid phone") ? "That phone number can't receive texts." : error.message);
  const q = data as {
    message_id: string;
    conversation_id: string;
    status: "queued" | "blocked" | "simulated";
    reason: string | null;
    from: string | null;
    subaccount_sid: string | null;
    messaging_service_sid: string | null;
  };
  const result: SendResult = { messageId: q.message_id, conversationId: q.conversation_id, status: q.status, reason: q.reason };
  if (q.status !== "queued") return result;

  const account = q.subaccount_sid ?? env.TWILIO_ACCOUNT_SID!;
  const form = new URLSearchParams({ To: input.to, Body: input.body.trim().slice(0, 1600), StatusCallback: `${webhookBase()}/api/webhooks/twilio/status` });
  if (q.messaging_service_sid) form.set("MessagingServiceSid", q.messaging_service_sid);
  else form.set("From", q.from!);
  let sid: string | null = null;
  let failure: string | null = null;
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { sid?: string; code?: number; message?: string };
    if (res.ok && body.sid) sid = body.sid;
    else {
      failure = String(body.code ?? res.status);
      console.error("twilio: send failed", res.status, body.code, body.message);
    }
  } catch (e) {
    failure = "network";
    console.error("twilio: send failed", e);
  }
  await supabase.rpc("sms_mark_sent", { p_message: q.message_id, p_twilio_sid: sid, p_status: sid ? "sent" : "failed", p_error: failure });
  return { ...result, status: sid ? "sent" : "failed", reason: failure };
}

/** Texting setup for a business, read with the service role (for automatic texts). */
export async function messagingAccount(tenantId: string) {
  const { data } = await createServiceRoleClient()
    .from("messaging_accounts")
    .select("status, phone_number, send_confirmations, send_reminders, owner_alerts, owner_alert_phone")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  return data as {
    status: "pending" | "active" | "suspended";
    phone_number: string | null;
    send_confirmations: boolean;
    send_reminders: boolean;
    owner_alerts: boolean;
    owner_alert_phone: string | null;
  } | null;
}

export async function recordConsent(tenantId: string, phone: string, source: "booking_form" | "manual") {
  const { error } = await createServiceRoleClient().rpc("sms_record_consent", { p_tenant: tenantId, p_phone: phone, p_source: source });
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------- wording
// Every automatic text names the business and, for customers, how to stop texts.

const when = (iso: string, tz: string) => `${formatLongDay(iso, tz)} at ${formatTimeInZone(iso, tz)}`;

export const smsText = {
  confirmation: (o: { business: string; service: string; startsAt: string; tz: string; manageUrl: string | null }) =>
    `${o.business}: You're booked for ${o.service} on ${when(o.startsAt, o.tz)}.${o.manageUrl ? ` Change or cancel: ${o.manageUrl}` : ""} Reply STOP to opt out.`,
  rescheduled: (o: { business: string; service: string; startsAt: string; tz: string }) =>
    `${o.business}: Your ${o.service} is now ${when(o.startsAt, o.tz)}. Reply STOP to opt out.`,
  cancelled: (o: { business: string; service: string; startsAt: string; tz: string }) =>
    `${o.business}: Your ${o.service} on ${when(o.startsAt, o.tz)} is cancelled. Reply here if you'd like to rebook. Reply STOP to opt out.`,
  reminder: (o: { business: string; service: string; startsAt: string; tz: string; manageUrl: string | null }) =>
    `${o.business}: Reminder, your ${o.service} is tomorrow, ${when(o.startsAt, o.tz)}.${o.manageUrl ? ` Need to change it? ${o.manageUrl}` : " Need to change it? Reply to this text."} Reply STOP to opt out.`,
  ownerNewBooking: (o: { name: string; phone: string; service: string; startsAt: string; tz: string }) =>
    `Nexora: New booking. ${o.name} (${formatPhone(o.phone)}) booked ${o.service} for ${when(o.startsAt, o.tz)}.`,
  ownerChange: (o: { name: string; service: string; startsAt: string; tz: string; cancelled: boolean }) =>
    o.cancelled
      ? `Nexora: ${o.name} cancelled ${o.service} on ${when(o.startsAt, o.tz)}.`
      : `Nexora: ${o.name} moved ${o.service} to ${when(o.startsAt, o.tz)}.`,
  ownerInbound: (o: { from: string; body: string }) => `Nexora: New text from ${o.from}: ${o.body.slice(0, 300)}`,
};
