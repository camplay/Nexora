import { NextResponse, type NextRequest } from "next/server";
import { createServiceRoleClient } from "@/server/db/admin";
import { validTwilioSignature, webhookBase } from "@/server/integrations/twilio";

/** Delivery updates for texts Nexora sent (Twilio's StatusCallback). Signature checked. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const params: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") params[k] = v;
  if (!validTwilioSignature(`${webhookBase()}/api/webhooks/twilio/status`, params, request.headers.get("x-twilio-signature"))) {
    return new NextResponse("Invalid signature", { status: 403 });
  }
  if (!params.MessageSid || !params.MessageStatus) return new NextResponse(null, { status: 204 });
  const { error } = await createServiceRoleClient().rpc("sms_status_update", {
    p_twilio_sid: params.MessageSid,
    p_status: params.MessageStatus,
    p_error: params.ErrorCode ?? null,
  });
  if (error) {
    console.error("twilio status: update failed", error.message);
    return new NextResponse(null, { status: 500 });
  }
  return new NextResponse(null, { status: 204 });
}
