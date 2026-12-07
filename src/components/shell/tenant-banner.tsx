import type { TenantContext } from "@/server/auth/tenant";

/** Shown above every dashboard page when a tenant is read-only or an admin is impersonating. */
export function TenantBanner({ ctx }: { ctx: TenantContext | null }) {
  if (!ctx) return null;
  if (ctx.impersonationId) {
    return (
      <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 bg-warning-subtle px-4 py-2 text-label text-warning md:px-6 lg:px-8">
        <span>You are viewing {ctx.tenant.name} as a Nexora admin. Every change is recorded in the audit log.</span>
        <form action="/admin/impersonation/end" method="post">
          <input type="hidden" name="impersonationId" value={ctx.impersonationId} />
          <button type="submit" className="font-medium underline underline-offset-4">Exit to admin</button>
        </form>
      </div>
    );
  }
  if (ctx.tenant.status !== "active") {
    return (
      <div role="status" className="border-b border-destructive/30 bg-destructive-subtle px-4 py-2 text-label text-destructive md:px-6 lg:px-8">
        This account is {ctx.tenant.status}. You can view your data, but changes are turned off. Contact Nexora support to reactivate it.
      </div>
    );
  }
  return null;
}
