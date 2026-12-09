import type { Metadata } from "next";
import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { INSIGHT_PERIODS, parseInsightPeriod } from "@/lib/business-metrics";
import { formatDay } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { roleAtLeast } from "@/server/auth/roles";
import { aiAvailable } from "@/server/ai/gateway";
import { getMetricsPair, listReports } from "@/server/services/ai-insights";
import { AiTabs, WriteReportForm } from "../forms";
import { DemoPlaceholder, aiPageContext } from "../shared";
import { MetricTiles, SourceList } from "./parts";

export const metadata: Metadata = { title: "Insights" };
export const maxDuration = 60;

export default async function AiInsightsPage({ params, searchParams }: PageProps<"/app/[tenant]/ai/insights">) {
  const [{ tenant: slug }, sp] = await Promise.all([params, searchParams]);
  const ctx = await aiPageContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const days = parseInsightPeriod(typeof sp.days === "string" ? sp.days : undefined);

  if (!roleAtLeast(ctx.role, "admin")) {
    return (
      <PageContainer>
        <PageHeader title="AI" description="Business numbers and AI insights." />
        <AiTabs />
        <Card>
          <CardHeader>
            <CardTitle>For owners and admins</CardTitle>
            <CardDescription>Business numbers and reports are only shown to owners and admins. Ask one of them if you need a report.</CardDescription>
          </CardHeader>
        </Card>
      </PageContainer>
    );
  }

  const [pair, reports] = await Promise.all([getMetricsPair(ctx.tenant.id, days), listReports(ctx.tenant.id)]);
  const tz = ctx.tenant.timezone;
  const canRun = aiAvailable() && ctx.canWrite;

  return (
    <PageContainer>
      <PageHeader title="AI" description="Your numbers, and what AI makes of them. The numbers are free; only AI write-ups use credits." />
      <AiTabs />
      <div className="grid gap-6">
        <Card>
          <CardHeader className="flex flex-wrap items-start justify-between gap-3 sm:flex-row">
            <div className="grid gap-1.5">
              <CardTitle>Your numbers</CardTitle>
              <CardDescription>The last {days} days, compared with the {days} days before.</CardDescription>
            </div>
            <nav aria-label="Period" className="flex gap-1">
              {INSIGHT_PERIODS.map((p) => (
                <Link
                  key={p}
                  href={`/app/${slug}/ai/insights?days=${p}`}
                  aria-current={p === days ? "page" : undefined}
                  className={cn("rounded-md border px-3 py-1.5 text-label", p === days ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted")}
                >
                  {p} days
                </Link>
              ))}
            </nav>
          </CardHeader>
          <CardContent className="grid gap-6">
            <MetricTiles current={pair.current} previous={pair.previous} />
            <SourceList metrics={pair.current} />
            <p className="text-caption text-muted-foreground">
              Right now: {pair.current.leads.open_now} open leads ({pair.current.leads.open_untouched_7d} untouched for a week or more) and {pair.current.tasks.overdue_now} overdue tasks.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ask AI what it means</CardTitle>
            <CardDescription>
              AI reads only these numbers, never your customers&apos; details. Insight cards are short and point to what to do next; a report is a written summary you can print or save as a PDF.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {canRun ? (
              <div className="flex flex-wrap gap-6">
                <WriteReportForm slug={slug} days={days} kind="insights" label="Get insights" credits="About 5 credits" />
                <WriteReportForm slug={slug} days={days} kind="report" label="Write a report" credits="About 10 credits" />
              </div>
            ) : (
              <p className="text-label text-muted-foreground">AI isn&apos;t available right now.</p>
            )}
            <p className="mt-3 text-caption text-muted-foreground">
              Want insights every Monday? Switch on Weekly insights in <Link href={`/app/${slug}/ai/settings`} className="underline underline-offset-4">AI settings</Link>.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Saved insights and reports</CardTitle>
          </CardHeader>
          <CardContent>
            {reports.length === 0 ? (
              <p className="text-label text-muted-foreground">Nothing yet. Insights and reports you ask for are kept here.</p>
            ) : (
              <ul className="grid divide-y">
                {reports.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                    <Link href={`/app/${slug}/ai/insights/${r.id}`} className="text-body font-semibold underline-offset-4 hover:underline">{r.title}</Link>
                    <span className="flex items-center gap-2 text-caption text-muted-foreground">
                      <StatusBadge tone={r.kind === "insights" ? "info" : "neutral"}>{r.kind === "insights" ? "Insights" : "Report"}</StatusBadge>
                      {r.trigger === "weekly" ? "Weekly, " : ""}
                      {formatDay(r.created_at, tz)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
