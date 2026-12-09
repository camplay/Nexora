import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { createUserClient } from "@/server/db/server";
import { getCurrentUser, requireProfile, type Profile } from "@/server/auth/session";
import { roleAtLeast, type MemberRole } from "@/server/auth/roles";

export const IMPERSONATION_COOKIE = "nx_imp";

export type TenantStatus = "active" | "suspended" | "cancelled";

export type TenantContext = {
  profile: Profile;
  tenant: { id: string; name: string; slug: string; status: TenantStatus; timezone: string };
  /** The caller's effective role. Platform admins acting on a tenant get "owner". */
  role: MemberRole;
  /** Set when a platform admin is viewing this tenant through an audited impersonation. */
  impersonationId: string | null;
  canWrite: boolean;
};

/**
 * Resolves the tenant for a dashboard request from its URL slug and verifies that the
 * signed-in user may access it. The slug is only a lookup key: access is decided from
 * the user's membership (or an active, audited admin impersonation), and RLS enforces
 * the same rule again in the database. Unknown or forbidden tenants return 404 so the
 * existence of other businesses is not revealed.
 */
export const getTenantContext = cache(async (slug: string): Promise<TenantContext> => {
  // Verify the session first (cached), then read the profile and the tenant with the caller's
  // membership in parallel: one round trip instead of three in a row.
  const user = await getCurrentUser();
  if (!user) await requireProfile(`/app/${slug}`); // redirects to sign-in
  const supabase = await createUserClient();
  const [profile, { data: row }] = await Promise.all([
    requireProfile(`/app/${slug}`),
    supabase
      .from("tenants")
      .select("id, name, slug, status, timezone, tenant_members(role)")
      .eq("slug", slug)
      .eq("tenant_members.user_id", user!.id)
      .maybeSingle(),
  ]);
  if (!row) notFound();
  const { tenant_members: memberships, ...tenant } = row as typeof row & { tenant_members: { role: MemberRole }[] };
  const membership = memberships[0] ?? null;

  let role = (membership?.role as MemberRole | undefined) ?? null;
  let impersonationId: string | null = null;

  if (!role && profile.is_platform_admin) {
    const impId = (await cookies()).get(IMPERSONATION_COOKIE)?.value;
    if (impId) {
      const { data: imp } = await supabase
        .from("admin_impersonations")
        .select("id, tenant_id, ended_at, expires_at")
        .eq("id", impId)
        .eq("admin_id", profile.id)
        .maybeSingle();
      if (imp && imp.tenant_id === tenant.id && !imp.ended_at && new Date(imp.expires_at) > new Date()) {
        role = "owner";
        impersonationId = imp.id;
      }
    }
    if (!role) redirect(`/admin/tenants/${tenant.id}?impersonate=required`);
  }
  if (!role) notFound();

  const canWrite = profile.is_platform_admin || tenant.status === "active";
  return { profile, tenant: tenant as TenantContext["tenant"], role, impersonationId, canWrite };
});

/** Use in Server Actions: throws if the caller lacks the role or the tenant is read-only. */
export async function requireTenantRole(slug: string, min: MemberRole, opts: { write?: boolean } = {}) {
  const ctx = await getTenantContext(slug);
  if (!roleAtLeast(ctx.role, min)) throw new ForbiddenError("You don't have permission to do that.");
  if (opts.write && !ctx.canWrite) {
    throw new ForbiddenError("This account is suspended, so changes are turned off.");
  }
  return ctx;
}

export class ForbiddenError extends Error {}
