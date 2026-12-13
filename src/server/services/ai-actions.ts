import "server-only";
import type { AiMode } from "@/lib/ai-actions";
import { createUserClient } from "@/server/db/server";
import type { MemberRole } from "@/server/auth/roles";

/**
 * AI section data for the dashboard. Everything runs as the signed-in member, so RLS decides
 * what they see: staff and up see the action queue; owners and admins see every AI request,
 * others only their own. Provider cost is never read here.
 */

export type ActionTypeSetting = {
  key: string;
  label: string;
  sentence: string;
  risk: "low" | "medium" | "high";
  max_mode: AiMode;
  default_mode: AiMode;
  approver_role: MemberRole | null;
  available: boolean;
  mode: AiMode;
  effective_mode: AiMode;
  daily_limit: number;
  granted_by: string | null;
  granted_by_name: string | null;
  used_today: number;
};
export type AutonomySettings = { ceiling: AiMode; types: ActionTypeSetting[] };

export type ActionStatus = "proposed" | "approved" | "rejected" | "expired" | "executing" | "succeeded" | "failed" | "cancelled";
export type ActionRow = {
  id: string;
  action_type: string;
  params: Record<string, unknown>;
  edited_params: Record<string, unknown> | null;
  summary: string;
  mode: "advisory" | "approval" | "autonomous";
  status: ActionStatus;
  proposed_by: "user" | "system";
  trigger_type: string | null;
  expires_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_reason: string | null;
  finished_at: string | null;
  error: string | null;
  created_at: string;
  contact: { id: string; name: string } | null;
};

export type AiRequestRow = {
  id: string;
  created_at: string;
  feature: string;
  status: "reserved" | "running" | "succeeded" | "failed" | "rejected" | "abandoned";
  actor_type: "user" | "system" | "platform";
  user_id: string | null;
  credit_units: number;
  reject_reason: string | null;
  error_code: string | null;
  trigger_type: string | null;
};

const ACTION_COLUMNS =
  "id, action_type, params, edited_params, summary, mode, status, proposed_by, trigger_type, expires_at, approved_by, approved_at, rejected_reason, finished_at, error, created_at, contact:contacts(id, name)";

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(error.message);
}

export async function getAutonomySettings(tenantId: string): Promise<AutonomySettings> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("ai_action_modes", { p_tenant: tenantId });
  fail(error);
  return data as AutonomySettings;
}

/** Suggestions and approvals that still need a person. */
export async function listOpenActions(tenantId: string, opts: { contactId?: string; limit?: number } = {}) {
  const supabase = await createUserClient();
  let q = supabase
    .from("ai_actions")
    .select(ACTION_COLUMNS)
    .eq("tenant_id", tenantId)
    .eq("status", "proposed")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 200);
  if (opts.contactId) q = q.eq("contact_id", opts.contactId);
  const { data, error } = await q;
  fail(error);
  return (data ?? []) as unknown as ActionRow[];
}

export async function listRecentActions(tenantId: string, limit = 100) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("ai_actions")
    .select(ACTION_COLUMNS)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);
  fail(error);
  return (data ?? []) as unknown as ActionRow[];
}

export async function listAiRequests(tenantId: string, opts: { sinceDays?: number; limit?: number } = {}) {
  const supabase = await createUserClient();
  let q = supabase
    .from("ai_usage")
    .select("id, created_at, feature, status, actor_type, user_id, credit_units, reject_reason, error_code, trigger_type")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 100);
  if (opts.sinceDays) q = q.gte("created_at", new Date(Date.now() - opts.sinceDays * 86_400_000).toISOString());
  const { data, error } = await q;
  fail(error);
  return (data ?? []).map((r) => ({ ...r, credit_units: Number(r.credit_units ?? 0) })) as AiRequestRow[];
}

export async function setActionPolicy(tenantId: string, type: string, mode: AiMode, dailyLimit: number | null) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("ai_set_action_policy", { p_tenant: tenantId, p_type: type, p_mode: mode, p_daily_limit: dailyLimit });
  if (error) {
    if (error.message.includes("not authorized")) throw new Error("Only owners and admins can change this.");
    if (error.message.includes("not allowed")) throw new Error("Nexora doesn't allow that mode for this action.");
    if (error.message.includes("not available")) throw new Error("This action isn't available yet.");
    throw new Error(error.message);
  }
}

export async function setAutonomyCeiling(tenantId: string, mode: AiMode) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("ai_set_autonomy_ceiling", { p_tenant: tenantId, p_mode: mode });
  if (error) {
    if (error.message.includes("not authorized")) throw new Error("Only an owner can give AI more freedom. Admins can lower it.");
    throw new Error(error.message);
  }
}

export async function decideAction(actionId: string, approve: boolean, editedParams: Record<string, unknown> | null, reason: string | null) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("ai_decide_action", {
    p_action: actionId,
    p_approve: approve,
    p_edited_params: editedParams,
    p_reason: reason,
  });
  if (error) {
    if (error.message.includes("not authorized")) throw new Error("You can't approve this kind of action.");
    if (error.message.includes("already decided")) throw new Error("Someone already dealt with this.");
    if (error.message.includes("AI is off")) throw new Error("AI is switched off, so nothing can run. Turn it on first.");
    if (error.message.includes("switched off")) throw new Error("This action is switched off in AI settings.");
    if (error.message.includes("not available")) throw new Error("This action isn't available yet.");
    throw new Error(error.message);
  }
  return (data as { status: string }).status;
}

/** One action by id (for the approve form, which needs the original params). */
export async function getAction(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("ai_actions").select(ACTION_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  fail(error);
  return data as unknown as ActionRow | null;
}
