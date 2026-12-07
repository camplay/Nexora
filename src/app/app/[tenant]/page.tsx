import { Suspense } from "react";
import type { Metadata } from "next";
import { LayoutDashboard } from "lucide-react";
import { OverviewDashboard } from "@/components/dashboard/overview";
import { OverviewSkeleton } from "@/components/dashboard/overview-skeleton";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { demoOverview } from "@/lib/demo";
import { getWorkspaceContext } from "@/lib/workspace";

export const metadata: Metadata = { title: "Overview" };

async function OverviewContent({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const ctx = await getWorkspaceContext(tenant);
  if (!ctx) return null; // layout renders notFound()

  // Demo workspaces render sample data; live workspaces will load from src/server in Phase 1.
  const data = ctx.demo ? demoOverview : null;

  return data ? (
    <OverviewDashboard data={data} basePath={ctx.workspace.basePath} />
  ) : (
    <EmptyState
      icon={LayoutDashboard}
      title="No activity yet"
      description="Leads, bookings and messages will appear here once your website is connected."
    />
  );
}

export default function OverviewPage({ params }: PageProps<"/app/[tenant]">) {
  return (
    <PageContainer>
      <PageHeader title="Overview" description="How your business is doing over the last 30 days." />
      <Suspense fallback={<OverviewSkeleton />}>
        <OverviewContent params={params} />
      </Suspense>
    </PageContainer>
  );
}
