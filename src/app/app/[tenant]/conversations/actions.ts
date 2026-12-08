"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { normalizePhone } from "@/lib/crm";
import { requireTenantRole } from "@/server/auth/tenant";
import { errorMessage } from "@/server/actions";
import { sendSms } from "@/server/integrations/twilio";
import * as messaging from "@/server/services/messaging";

const str = (form: FormData, key: string) => String(form.get(key) ?? "");

function oops(e: unknown): ActionState {
  unstable_rethrow(e);
  return { error: errorMessage(e) };
}

const BLOCK_REASONS: Record<string, string> = {
  "texting not set up": "Texting isn't switched on for your business yet.",
  "opted out": "This person replied STOP, so they can't be texted. They can reply START to opt back in.",
  "no consent": "This person hasn't agreed to texts yet. They need to text you first, or tick the box when booking.",
  "monthly limit reached": "You've reached this month's texting limit. Contact Nexora support to raise it.",
  "too many texts to this number": "That's a lot of texts to one person in the last hour. Please wait a little.",
  "business not active": "Your account is paused, so texts can't be sent.",
};

/** Sends a text in a conversation, or starts one with ?phone=. */
export async function sendTextAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string | null = null;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const body = str(form, "body").trim();
    if (!body) return { error: "Write a message first.", fieldErrors: { body: "Write a message first." } };
    if (body.length > 1600) return { error: "Keep texts under 1,600 characters.", fieldErrors: { body: "Too long." } };
    let phone: string | null = null;
    const convId = z.uuid().safeParse(form.get("conversationId"));
    if (convId.success) {
      phone = (await messaging.getConversation(ctx.tenant.id, convId.data))?.phone ?? null;
    } else {
      phone = normalizePhone(str(form, "phone"));
    }
    if (!phone) return { error: "That conversation wasn't found." };
    const r = await sendSms({ tenantId: ctx.tenant.id, to: phone, body, kind: "manual", sentBy: ctx.profile.id });
    revalidatePath(`/app/${ctx.tenant.slug}/conversations`);
    if (r.status === "blocked") return { error: BLOCK_REASONS[r.reason ?? ""] ?? "That text couldn't be sent." };
    if (r.status === "failed") return { error: "Twilio didn't accept that text. Check the number and try again." };
    if (!convId.success) target = `/app/${ctx.tenant.slug}/conversations?c=${r.conversationId}`;
    else return { ok: true, message: r.status === "simulated" ? "Saved in test mode. Texts go out once Twilio is connected." : undefined };
  } catch (e) {
    return oops(e);
  }
  redirect(target!);
}

export async function saveChoicesAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const raw = str(form, "owner_alert_phone").trim();
    const alertPhone = raw ? normalizePhone(raw) : null;
    if (raw && !alertPhone) return { error: "Check the phone number.", fieldErrors: { owner_alert_phone: "Enter a mobile number with area code." } };
    await messaging.saveChoices(ctx.tenant.id, {
      send_confirmations: form.get("send_confirmations") === "on",
      send_reminders: form.get("send_reminders") === "on",
      owner_alerts: form.get("owner_alerts") === "on",
      owner_alert_phone: alertPhone,
    });
    revalidatePath(`/app/${ctx.tenant.slug}/conversations`, "layout");
    return { ok: true, message: "Texting settings saved." };
  } catch (e) {
    return oops(e);
  }
}

const STATUSES = ["pending", "active", "suspended"] as const;
const REG = ["not_started", "pending", "approved", "failed"] as const;

/** Platform admins only: connect the business's Twilio number. The database checks again. */
export async function adminSetAccountAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "viewer");
    if (!ctx.profile.is_platform_admin) return { error: "Only Nexora admins can connect numbers." };
    const phoneRaw = str(form, "phone").trim();
    const phone = phoneRaw ? normalizePhone(phoneRaw) : "";
    if (phone === null) return { error: "Check the phone number.", fieldErrors: { phone: "Enter the Twilio number with area code." } };
    const parsed = z
      .object({
        status: z.enum(STATUSES),
        brand: z.enum(REG),
        campaign: z.enum(REG),
        monthlyLimit: z.coerce.number().int().min(0).max(100000),
        subaccountSid: z.string().trim().regex(/^(AC[0-9a-f]{32})?$/, "Starts with AC"),
        messagingServiceSid: z.string().trim().regex(/^(MG[0-9a-f]{32})?$/, "Starts with MG"),
      })
      .safeParse({
        status: str(form, "status"),
        brand: str(form, "brand"),
        campaign: str(form, "campaign"),
        monthlyLimit: str(form, "monthlyLimit"),
        subaccountSid: str(form, "subaccountSid"),
        messagingServiceSid: str(form, "messagingServiceSid"),
      });
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const i of parsed.error.issues) fe[String(i.path[0])] ??= i.message;
      return { error: "Check the highlighted fields.", fieldErrors: fe };
    }
    await messaging.adminSetAccount(ctx.tenant.id, { phone, ...parsed.data });
    revalidatePath(`/app/${ctx.tenant.slug}/conversations`, "layout");
    return { ok: true, message: "Texting account saved." };
  } catch (e) {
    return oops(e);
  }
}
