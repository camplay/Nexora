import "server-only";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";

/** Texting inbox and settings for the dashboard. Reads run as the signed-in user (RLS). */

export type MessagingAccount = {
  status: "pending" | "active" | "suspended";
  phone_number: string | null;
  twilio_subaccount_sid: string | null;
  messaging_service_sid: string | null;
  a2p_brand_status: "not_started" | "pending" | "approved" | "failed";
  a2p_campaign_status: "not_started" | "pending" | "approved" | "failed";
  send_confirmations: boolean;
  send_reminders: boolean;
  owner_alerts: boolean;
  owner_alert_phone: string | null;
  monthly_limit: number;
};
export type ConversationRow = {
  id: string;
  phone: string;
  contact_id: string | null;
  last_message_at: string;
  last_message_preview: string | null;
  unread_count: number;
  contact: { id: string; name: string } | null;
};
export type MessageRow = {
  id: string;
  direction: "inbound" | "outbound";
  kind: string;
  body: string;
  status: string;
  error_code: string | null;
  segments: number;
  created_at: string;
  sender: { full_name: string | null; email: string } | null;
};

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(friendlyDbError(error.message));
}

export async function getAccount(tenantId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("messaging_accounts")
    .select("status, phone_number, twilio_subaccount_sid, messaging_service_sid, a2p_brand_status, a2p_campaign_status, send_confirmations, send_reminders, owner_alerts, owner_alert_phone, monthly_limit")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  fail(error);
  return data as MessagingAccount | null;
}

export async function saveChoices(tenantId: string, v: { send_confirmations: boolean; send_reminders: boolean; owner_alerts: boolean; owner_alert_phone: string | null }) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("messaging_accounts").update(v).eq("tenant_id", tenantId).select("tenant_id");
  fail(error);
  if (!data?.length) throw new Error("Texting isn't set up for this business yet.");
}

export async function adminSetAccount(tenantId: string, v: {
  phone: string;
  subaccountSid: string;
  messagingServiceSid: string;
  status: MessagingAccount["status"];
  brand: MessagingAccount["a2p_brand_status"];
  campaign: MessagingAccount["a2p_campaign_status"];
  monthlyLimit: number;
}) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("admin_set_messaging_account", {
    p_tenant: tenantId,
    p_phone: v.phone,
    p_subaccount_sid: v.subaccountSid,
    p_messaging_service_sid: v.messagingServiceSid,
    p_status: v.status,
    p_brand_status: v.brand,
    p_campaign_status: v.campaign,
    p_monthly_limit: v.monthlyLimit,
  });
  if (error?.message.includes("needs a phone number")) throw new Error("Add the phone number before turning texting on.");
  if (error?.message.includes("messaging_accounts_phone_number_key")) throw new Error("That number is already connected to another business.");
  if (error?.message.includes("check")) throw new Error("Check the number (+1…), and that the Twilio ids start with AC… and MG….");
  fail(error);
}

export async function listConversations(tenantId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("id, phone, contact_id, last_message_at, last_message_preview, unread_count, contact:contacts(id, name)")
    .eq("tenant_id", tenantId)
    .order("last_message_at", { ascending: false })
    .limit(200);
  fail(error);
  return (data ?? []) as unknown as ConversationRow[];
}

export async function getConversation(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("id, phone, contact_id, last_message_at, last_message_preview, unread_count, contact:contacts(id, name)")
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .maybeSingle();
  fail(error);
  return data as unknown as ConversationRow | null;
}

export async function findConversationByPhone(tenantId: string, phone: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("conversations").select("id").eq("tenant_id", tenantId).eq("phone", phone).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

export async function listMessages(tenantId: string, conversationId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("messages")
    .select("id, direction, kind, body, status, error_code, segments, created_at, sender:profiles(full_name, email)")
    .eq("tenant_id", tenantId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(200);
  fail(error);
  return ((data ?? []) as unknown as MessageRow[]).reverse();
}

export async function markRead(tenantId: string, conversationId: string) {
  const supabase = await createUserClient();
  await supabase.from("conversations").update({ unread_count: 0 }).eq("tenant_id", tenantId).eq("id", conversationId).gt("unread_count", 0);
}

/** Texts sent this calendar month (UTC), for the usage line. */
export async function monthUsage(tenantId: string) {
  const supabase = await createUserClient();
  const start = new Date();
  const from = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)).toISOString();
  const { data, error } = await supabase
    .from("messages")
    .select("segments, status")
    .eq("tenant_id", tenantId)
    .eq("direction", "outbound")
    .gte("created_at", from)
    .neq("status", "blocked")
    .limit(100000);
  fail(error);
  const rows = (data ?? []) as { segments: number; status: string }[];
  return { texts: rows.length, segments: rows.reduce((s, r) => s + r.segments, 0), simulated: rows.filter((r) => r.status === "simulated").length };
}
