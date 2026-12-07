import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { ShellSkeleton } from "@/components/shell/shell-skeleton";
import { requirePlatformAdmin } from "@/server/auth/session";
import { initials } from "@/lib/workspace";
import { adminFooterNav, adminMobileTabs, adminNav } from "./nav";

export const metadata: Metadata = { title: { template: "%s · Nexora Admin", default: "Nexora Admin" }, robots: { index: false } };

async function AdminShell({ children }: { children: React.ReactNode }) {
  const profile = await requirePlatformAdmin();
  const name = profile.full_name || profile.email;
  return (
    <AppShell
      nav={adminNav}
      footerNav={adminFooterNav}
      mobileTabs={adminMobileTabs}
      workspace={{ name: "Nexora Admin", basePath: "/admin", subtitle: "Platform", initials: "NX" }}
      user={{ name, email: profile.email, initials: initials(name), role: "Platform admin" }}
    >
      {children}
    </AppShell>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
