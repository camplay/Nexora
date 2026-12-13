import "server-only";
import { roleAtLeast } from "@/server/auth/roles";
import type { TenantContext } from "@/server/auth/tenant";
import { createUserClient } from "@/server/db/server";
import { approvalsWaiting } from "@/server/services/dashboard";
import { NOTIFICATION_KINDS, type NotificationKind } from "@/lib/notifications";
import { aiStatus, type AiStatus } from "@/server/ai/credits";
import { aiAvailable } from "@/server/ai/gateway";
import { getAiBalance } from "@/server/ai/wallet";

/**
 * In-app notifications. Rows are created by database triggers (see the notifications
 * migration); here people only read theirs, mark them read and choose what to hear about.
 * Every query runs as the signed-in user, and RLS limits it to their own rows.
 */

export type NotificationRow = {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  href: string;
  read_at: string | null;
  created_at: string;
};

function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export async function listNotifications(tenantId: string, userId: string, limit = 20): Promise<NotificationRow[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("notifications").select("id, kind, title, body, href, read_at, created_at")
    .eq("tenant_id", tenantId).eq("user_id", userId).order("created_at", { ascending: false }).limit(limit);
  fail(error);
  return (data ?? []) as NotificationRow[];
}

/** Marks one notification, or all of them when id is null, as read. */
export async function markRead(tenantId: string, userId: string, id: string | null) {
  const supabase = await createUserClient();
  let q = supabase.from("notifications").update({ read_at: new Date().toISOString() })
    .eq("tenant_id", tenantId).eq("user_id", userId).is("read_at", null);
  if (id) q = q.eq("id", id);
  const { error } = await q;
  fail(error);
}

export type ShellCounts = { notifications: number; texts: number; approvals: number | null; ai: AiStatus };

/** The small numbers the shell shows: unread notifications, unread texts, approvals waiting. */
export async function shellCounts(ctx: TenantContext): Promise<ShellCounts> {
  const supabase = await createUserClient();
  const head = { count: "exact" as const, head: true };
  const [notes, texts, approvals, balance] = await Promise.all([
    supabase.from("notifications").select("id", head).eq("tenant_id", ctx.tenant.id).eq("user_id", ctx.profile.id).is("read_at", null),
    supabase.from("conversations").select("id", head).eq("tenant_id", ctx.tenant.id).gt("unread_count", 0),
    roleAtLeast(ctx.role, "staff") ? approvalsWaiting(ctx) : Promise.resolve(null),
    aiAvailable() ? getAiBalance(ctx.tenant.id) : Promise.resolve(null),
  ]);
  fail(notes.error);
  fail(texts.error);
  return { notifications: notes.count ?? 0, texts: texts.count ?? 0, approvals, ai: aiStatus(aiAvailable(), balance) };
}

export async function getMutedKinds(tenantId: string, userId: string): Promise<NotificationKind[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("notification_prefs").select("muted").eq("tenant_id", tenantId).eq("user_id", userId).maybeSingle();
  fail(error);
  return ((data?.muted ?? []) as string[]).filter((k): k is NotificationKind => (NOTIFICATION_KINDS as readonly string[]).includes(k));
}

export async function saveMutedKinds(tenantId: string, userId: string, muted: NotificationKind[]) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("notification_prefs")
    .upsert({ tenant_id: tenantId, user_id: userId, muted, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,user_id" });
  fail(error);
}
