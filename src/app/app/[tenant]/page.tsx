import type { Metadata } from "next";
import { LayoutDashboard } from "lucide-react";
import { OverviewDashboard } from "@/components/dashboard/overview";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { demoOverview } from "@/lib/demo";
import { getWorkspaceContext } from "@/lib/workspace";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage({ params }: PageProps<"/app/[tenant]">) {
  const { tenant } = await params;
  const ctx = await getWorkspaceContext(tenant);
  if (!ctx) return null; // layout already renders notFound()

  // Demo workspaces render sample data; live workspaces will load from src/server in Phase 1.
  const data = ctx.demo ? demoOverview : null;

  return (
    <PageContainer>
      <PageHeader title="Overview" description={`How ${ctx.workspace.name} is doing over the last 30 days.`} />
      {data ? (
        <OverviewDashboard data={data} basePath={ctx.workspace.basePath} />
      ) : (
        <EmptyState
          icon={LayoutDashboard}
          title="No activity yet"
          description="Leads, bookings and messages will appear here once your website is connected."
        />
      )}
    </PageContainer>
  );
}
