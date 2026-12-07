import "server-only";
import { DEMO_TENANT_SLUG, demoUser, demoWorkspace, isDemoEnabled } from "@/lib/demo";
import type { ShellUser, ShellWorkspace } from "@/components/shell/types";

export interface WorkspaceContext {
  workspace: ShellWorkspace & { slug: string };
  user: ShellUser;
  demo: boolean;
}

/**
 * Resolve the workspace for /app/[tenant].
 *
 * Today only the demo workspace exists (non-production only). Phase 1 replaces
 * the body with the Supabase tenant lookup + membership check in src/server,
 * keeping this return shape so the shell does not change.
 */
export async function getWorkspaceContext(slug: string): Promise<WorkspaceContext | null> {
  if (isDemoEnabled() && slug === DEMO_TENANT_SLUG) {
    return {
      workspace: { ...demoWorkspace, basePath: `/app/${demoWorkspace.slug}` },
      user: demoUser,
      demo: true,
    };
  }
  return null;
}
