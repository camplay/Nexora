import "server-only";
import { DEMO_TENANT_SLUG, demoUser, demoWorkspace, isDemoEnabled } from "@/lib/demo";
import type { ShellUser, ShellWorkspace } from "@/components/shell/types";
import { getTenantContext, type TenantContext } from "@/server/auth/tenant";
import { ROLE_LABELS } from "@/server/auth/roles";

export interface WorkspaceContext {
  workspace: ShellWorkspace & { slug: string };
  user: ShellUser;
  demo: boolean;
  /** Present for real tenants; null for the demo workspace. */
  tenant: TenantContext | null;
}

export function initials(text: string) {
  const parts = text.trim().split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

/**
 * Resolve the workspace for /app/[tenant].
 *
 * Real tenants are resolved by getTenantContext, which checks the signed-in user's
 * membership (or an audited admin impersonation) and 404s otherwise. The demo workspace
 * exists only outside production (see src/lib/demo).
 */
export async function getWorkspaceContext(slug: string): Promise<WorkspaceContext | null> {
  if (isDemoEnabled() && slug === DEMO_TENANT_SLUG) {
    return {
      workspace: { ...demoWorkspace, basePath: `/app/${demoWorkspace.slug}` },
      user: demoUser,
      demo: true,
      tenant: null,
    };
  }

  const ctx = await getTenantContext(slug);
  const name = ctx.profile.full_name || ctx.profile.email;
  return {
    workspace: {
      slug: ctx.tenant.slug,
      name: ctx.tenant.name,
      basePath: `/app/${ctx.tenant.slug}`,
      subtitle: ctx.tenant.status === "active" ? undefined : ctx.tenant.status === "suspended" ? "Suspended" : "Cancelled",
      initials: initials(ctx.tenant.name),
    },
    user: {
      name,
      email: ctx.profile.email,
      initials: initials(name),
      role: ctx.impersonationId ? "Nexora admin (viewing as owner)" : ROLE_LABELS[ctx.role],
    },
    demo: false,
    tenant: ctx,
  };
}
