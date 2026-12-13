import { Suspense } from "react";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { LayoutDashboard } from "lucide-react";
import {
  ActivityCard, AttentionCard, PerformanceCard, PipelineCard, ScheduleCard, SetupCard, TodayTiles,
} from "@/components/dashboard/overview";
import { CardSkeleton, OverviewSkeleton, TilesSkeleton } from "@/components/dashboard/skeletons";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { getWorkspaceContext } from "@/lib/workspace";
import type { TenantContext } from "@/server/auth/tenant";
import * as dashboard from "@/server/services/dashboard";
import { CommandCenterCard, loadCommandCenter } from "./command-center";
import { SignalsCard } from "./_signals/signals-card";
import { listSignals } from "@/server/services/signals";

export const metadata: Metadata = { title: "Command Center" };

// "Plan my day" and approving an AI action run in this page's requests.
export const maxDuration = 60;

/**
 * The business home: live records only. Each part loads in its own Suspense boundary, so a
 * slow report never holds up today's schedule, and a part that fails shows a short note
 * instead of taking the whole page down.
 */

function PartError({ what }: { what: string }) {
  return (
    <Card>
      <CardContent className="py-6 text-label text-muted-foreground">
        {what} didn&apos;t load. Refresh the page to try again.
      </CardContent>
    </Card>
  );
}

async function guarded<T>(what: string, load: () => Promise<T>, render: (data: T) => React.ReactNode) {
  let data: T;
  try {
    data = await load();
  } catch (error) {
    unstable_rethrow(error);
    console.error(`Overview: ${what} failed`, error);
    return <PartError what={what} />;
  }
  return render(data);
}

type Part = { ctx: TenantContext; basePath: string };

async function Setup({ ctx, basePath }: Part) {
  return guarded("Set-up steps", () => dashboard.getSetupSteps(ctx.tenant.id), (steps) => <SetupCard steps={steps} basePath={basePath} />);
}

async function Today({ ctx, basePath }: Part) {
  const tz = ctx.tenant.timezone;
  return guarded("Today", () => dashboard.getAttention(ctx), (data) => (
    <>
      <TodayTiles data={data} basePath={basePath} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6 [&>*]:min-w-0">
        <ScheduleCard data={data} basePath={basePath} timeZone={tz} />
        <AttentionCard data={data} basePath={basePath} timeZone={tz} />
      </div>
    </>
  ));
}

async function Signals({ ctx }: Part) {
  return guarded("Needs a look", () => listSignals(ctx), (r) => <SignalsCard slug={ctx.tenant.slug} signals={r.shown} more={r.more} />);
}

async function Ai({ ctx }: Part) {
  return guarded("AI", () => loadCommandCenter(ctx), (data) => <CommandCenterCard ctx={ctx} data={data} />);
}

async function Numbers({ ctx, basePath }: Part) {
  return guarded("Your numbers", () => dashboard.getPerformance(ctx), (data) => <PerformanceCard data={data} basePath={basePath} />);
}

async function Pipeline({ ctx, basePath }: Part) {
  return guarded("Open leads", () => dashboard.getPipelineSnapshot(ctx.tenant.id), (data) => <PipelineCard data={data} basePath={basePath} />);
}

async function Activity({ ctx, basePath }: Part) {
  return guarded("Recent activity", () => dashboard.getRecentActivity(ctx.tenant.id), (items) => (
    <ActivityCard items={items} basePath={basePath} timeZone={ctx.tenant.timezone} />
  ));
}

async function OverviewContent({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const ws = await getWorkspaceContext(tenant);
  if (!ws) return null; // layout renders notFound()
  if (!ws.tenant) {
    // The design-preview workspace has no database. Sample data lives in the demo business.
    return (
      <EmptyState
        icon={LayoutDashboard}
        title="No data in the design preview"
        description="This preview workspace has no records. To see the Overview with sample data, load the demo business from Admin > Demo."
      />
    );
  }
  const part = { ctx: ws.tenant, basePath: ws.workspace.basePath };
  return (
    <div className="flex min-w-0 flex-col gap-4 lg:gap-6">
      <Suspense fallback={null}><Setup {...part} /></Suspense>
      <Suspense fallback={<><TilesSkeleton /><div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6 [&>*]:min-w-0"><CardSkeleton /><CardSkeleton /></div></>}>
        <Today {...part} />
      </Suspense>
      <Suspense fallback={null}><Signals {...part} /></Suspense>
      <Suspense fallback={<CardSkeleton className="h-64" />}><Ai {...part} /></Suspense>
      <Suspense fallback={<CardSkeleton className="h-96" />}><Numbers {...part} /></Suspense>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6 [&>*]:min-w-0">
        <Suspense fallback={<CardSkeleton />}><Pipeline {...part} /></Suspense>
        <Suspense fallback={<CardSkeleton />}><Activity {...part} /></Suspense>
      </div>
    </div>
  );
}

export default function OverviewPage({ params }: PageProps<"/app/[tenant]">) {
  return (
    <PageContainer>
      <PageHeader title="Command Center" description="Today's work, what AI lined up for you, and how the business is doing." />
      <Suspense fallback={<OverviewSkeleton />}>
        <OverviewContent params={params} />
      </Suspense>
    </PageContainer>
  );
}
