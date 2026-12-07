import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { workspaceFooterNav, workspaceNav, allWorkspaceNavItems } from "@/components/shell/nav-config";
import { ShellSkeleton } from "@/components/shell/shell-skeleton";
import { getWorkspaceContext } from "@/lib/workspace";
import { TenantBanner } from "@/components/shell/tenant-banner";

const mobileTabs = ["", "contacts", "appointments", "conversations"].map(
  (s) => allWorkspaceNavItems.find((i) => i.segment === s)!,
);

async function WorkspaceShell({ params, children }: { params: Promise<{ tenant: string }>; children: React.ReactNode }) {
  const { tenant } = await params;
  const ctx = await getWorkspaceContext(tenant);
  if (!ctx) notFound();
  return (
    <AppShell
      nav={workspaceNav}
      footerNav={workspaceFooterNav}
      mobileTabs={mobileTabs}
      workspace={ctx.workspace}
      user={ctx.user}
      demo={ctx.demo}
    >
      <TenantBanner ctx={ctx.tenant} />
      {children}
    </AppShell>
  );
}

export default function WorkspaceLayout({ params, children }: LayoutProps<"/app/[tenant]">) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <WorkspaceShell params={params}>{children}</WorkspaceShell>
    </Suspense>
  );
}
