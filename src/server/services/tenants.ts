import "server-only";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";
import type { TenantStatus } from "@/server/auth/tenant";

export type TenantRow = {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  status_reason: string | null;
  industry: string | null;
  timezone: string;
  created_at: string;
  is_demo: boolean;
};

const TENANT_COLUMNS = "id, name, slug, status, status_reason, industry, timezone, created_at, is_demo";

/** All tenants the caller can see (every tenant for a platform admin, via RLS). */
export async function listTenants() {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("tenants").select(TENANT_COLUMNS).order("created_at", { ascending: false });
  if (error) throw new Error(friendlyDbError(error.message));
  return (data ?? []) as TenantRow[];
}

export async function getTenantById(id: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("tenants").select(TENANT_COLUMNS).eq("id", id).maybeSingle();
  return data as TenantRow | null;
}

export async function getMembersForMyTenants() {
  const supabase = await createUserClient();
  const { data } = await supabase.from("tenant_members").select("tenant_id, role, user_id, created_at, profiles(email, full_name)");
  return data ?? [];
}

export async function createTenant(input: { name: string; slug: string; industry?: string; timezone: string }) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("admin_create_tenant", {
    p_name: input.name,
    p_slug: input.slug,
    p_industry: input.industry || null,
    p_timezone: input.timezone,
  });
  if (error) throw new Error(friendlyDbError(error.message));
  return data as TenantRow;
}

export async function setTenantStatus(tenantId: string, status: TenantStatus, reason?: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("admin_set_tenant_status", {
    p_tenant: tenantId,
    p_status: status,
    p_reason: reason ?? null,
  });
  if (error) throw new Error(friendlyDbError(error.message));
}

export type DeletedTenant = { id: string; name: string; slug: string; sites: { id: string; slug: string }[]; hostnames: string[] };

/** Platform admins only (checked in the database): deletes a business and everything in it. */
export async function deleteTenant(tenantId: string, confirmSlug: string): Promise<DeletedTenant> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("admin_delete_tenant", { p_tenant: tenantId, p_confirm: confirmSlug });
  if (error?.message.includes("confirmation")) throw new Error("Type the business's address exactly to confirm.");
  if (error) throw new Error(friendlyDbError(error.message));
  return data as DeletedTenant;
}

export async function updateTenantBasics(tenantId: string, values: { name: string; industry: string | null; timezone: string }) {
  const supabase = await createUserClient();
  const { error, count } = await supabase.from("tenants").update(values, { count: "exact" }).eq("id", tenantId);
  if (error) throw new Error(friendlyDbError(error.message));
  if (!count) throw new Error("You don't have permission to do that.");
}

export async function updateTenantName(tenantId: string, name: string) {
  const supabase = await createUserClient();
  const { error, count } = await supabase.from("tenants").update({ name }, { count: "exact" }).eq("id", tenantId);
  if (error) throw new Error(friendlyDbError(error.message));
  if (!count) throw new Error("You don't have permission to do that.");
}

export async function getBusinessProfile(tenantId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("business_profiles").select("*").eq("tenant_id", tenantId).maybeSingle();
  return data;
}

export async function updateBusinessProfile(tenantId: string, values: Record<string, unknown>) {
  const supabase = await createUserClient();
  const { error, count } = await supabase
    .from("business_profiles")
    .update(values, { count: "exact" })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(friendlyDbError(error.message));
  if (!count) throw new Error("You don't have permission to do that.");
}

export async function listMembers(tenantId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase
    .from("tenant_members")
    .select("user_id, role, created_at, profiles(email, full_name)")
    .eq("tenant_id", tenantId)
    .order("created_at");
  return (data ?? []) as unknown as {
    user_id: string;
    role: string;
    created_at: string;
    profiles: { email: string; full_name: string | null } | null;
  }[];
}

export async function listPendingInvitations(tenantId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase
    .from("invitations")
    .select("id, email, role, expires_at, created_at")
    .eq("tenant_id", tenantId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  return data ?? [];
}

export async function setMemberRole(tenantId: string, userId: string, role: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("set_member_role", { p_tenant: tenantId, p_user: userId, p_role: role });
  if (error) throw new Error(friendlyDbError(error.message));
}

export async function removeMember(tenantId: string, userId: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("remove_member", { p_tenant: tenantId, p_user: userId });
  if (error) throw new Error(friendlyDbError(error.message));
}

export async function revokeInvitation(invitationId: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("revoke_invitation", { p_invitation: invitationId });
  if (error) throw new Error(friendlyDbError(error.message));
}

export async function listAuditLog(opts: { tenantId?: string; limit?: number } = {}) {
  const supabase = await createUserClient();
  let q = supabase
    .from("audit_log")
    .select("id, tenant_id, action, target_type, target_id, metadata, impersonation_id, created_at, actor:profiles(email), tenant:tenants(name, slug)")
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 100);
  if (opts.tenantId) q = q.eq("tenant_id", opts.tenantId);
  const { data } = await q;
  return (data ?? []) as unknown as {
    id: number;
    tenant_id: string | null;
    action: string;
    target_type: string | null;
    target_id: string | null;
    metadata: Record<string, unknown>;
    impersonation_id: string | null;
    created_at: string;
    actor: { email: string } | null;
    tenant: { name: string; slug: string } | null;
  }[];
}

export async function startImpersonation(tenantId: string, reason: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("start_impersonation", { p_tenant: tenantId, p_reason: reason });
  if (error) throw new Error(friendlyDbError(error.message));
  return data as { id: string; expires_at: string };
}

export async function endImpersonation(impersonationId: string) {
  const supabase = await createUserClient();
  await supabase.rpc("end_impersonation", { p_impersonation: impersonationId });
}

export async function recordAuditEvent(input: {
  tenantId: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  impersonationId?: string | null;
}) {
  const supabase = await createUserClient();
  await supabase.rpc("record_audit_event", {
    p_tenant: input.tenantId,
    p_action: input.action,
    p_target_type: input.targetType ?? null,
    p_target_id: input.targetId ?? null,
    p_metadata: input.metadata ?? {},
    p_impersonation: input.impersonationId ?? null,
  });
}
