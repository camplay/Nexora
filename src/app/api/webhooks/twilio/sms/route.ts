import { after, NextResponse, type NextRequest } from "next/server";
import { createServiceRoleClient } from "@/server/db/admin";
import { formatPhone } from "@/lib/crm";
import { sendSms, smsText, validTwilioSignature, webhookBase } from "@/server/integrations/twilio";
import { replyToInboundText } from "@/server/jobs/ai-triggers";

// The optional AI reply runs after Twilio gets its answer.
export const maxDuration = 60;

/**
 * Incoming texts from Twilio. Set each Nexora number's "A message comes in" webhook to
 * POST <TWILIO_MESSAGING_WEBHOOK_URL>/api/webhooks/twilio/sms. Requests without a valid
 * Twilio signature are refused. STOP, START and HELP replies are left to Twilio's built-in
 * responses; Nexora records the opt-out or opt-in.
 */

const twiml = (status = 200) =>
  new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', { status, headers: { "Content-Type": "text/xml" } });

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const params: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") params[k] = v;
  const url = `${webhookBase()}/api/webhooks/twilio/sms`;
  if (!validTwilioSignature(url, params, request.headers.get("x-twilio-signature"))) {
    return new NextResponse("Invalid signature", { status: 403 });
  }

  const { data, error } = await createServiceRoleClient().rpc("sms_receive", {
    p_to: params.To ?? null,
    p_from: params.From ?? null,
    p_body: params.Body ?? "",
    p_twilio_sid: params.MessageSid ?? null,
    p_opt_out_type: params.OptOutType ?? null,
  });
  if (error) {
    console.error("twilio inbound: save failed", error.message);
    // 500 makes Twilio retry; the database ignores the repeat.
    return twiml(500);
  }
  const r = data as {
    known: boolean;
    duplicate?: boolean;
    tenant_id?: string;
    keyword?: string | null;
    contact_name?: string | null;
    owner_alerts?: boolean;
    owner_alert_phone?: string | null;
  };
  if (r.known && !r.duplicate && !r.keyword && r.owner_alerts && r.owner_alert_phone && r.owner_alert_phone !== params.From) {
    const tenantId = r.tenant_id!;
    const alertPhone = r.owner_alert_phone;
    const from = r.contact_name ?? formatPhone(params.From);
    after(async () => {
      try {
        await sendSms({ tenantId, to: alertPhone, kind: "owner_alert", body: smsText.ownerInbound({ from, body: params.Body ?? "" }) });
      } catch (e) {
        console.error("twilio inbound: owner alert failed", e);
      }
    });
  }
  if (r.known && !r.duplicate && !r.keyword && r.tenant_id && params.From && params.MessageSid) {
    const input = { tenantId: r.tenant_id, from: params.From, messageSid: params.MessageSid };
    // Off unless the business switched on "Draft replies to incoming texts" (AI > Settings).
    after(() => replyToInboundText(input));
  }
  return twiml();
}
