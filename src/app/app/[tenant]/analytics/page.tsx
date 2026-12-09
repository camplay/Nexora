import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BarList } from "@/components/charts/bar-list";
import { DayColumns } from "@/components/charts/day-columns";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { INSIGHT_PERIODS, formatMetric, parseInsightPeriod } from "@/lib/business-metrics";
import { dayRange, shortDay, sourceLabel } from "@/lib/reports";
import { cn } from "@/lib/utils";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { getMetricsPair } from "@/server/services/ai-insights";
import { getTraffic, getTrends } from "@/server/services/reports";
import { MetricTiles } from "../ai/insights/parts";

export const metadata: Metadata = { title: "Analytics" };

const money = (cents: number) => formatMetric(cents, "money");
const STAGE_KIND: Record<string, string> = { open: "", won: " (won)", lost: " (lost)" };

export default async function AnalyticsPage({ params, searchParams }: PageProps<"/app/[tenant]/analytics">) {
  const [{ tenant: slug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspaceContext(slug);
  if (!ws) notFound();
  // The demo workspace has no database behind it.
  if (!ws.tenant) return <SectionPlaceholder segment="analytics" plannedFeatures={["traffic", "conversion funnels", "lead sources", "revenue trends"]} />;
  const ctx = ws.tenant;
  const days = parseInsightPeriod(typeof sp.days === "string" ? sp.days : undefined);
  const { from, to } = dayRange(days, ctx.tenant.timezone);
  const isAdmin = roleAtLeast(ctx.role, "admin");

  const [traffic, trends, pair] = await Promise.all([
    getTraffic(ctx.tenant.id, from, to),
    isAdmin ? getTrends(ctx.tenant.id, from, to) : null,
    isAdmin ? getMetricsPair(ctx.tenant.id, days) : null,
  ]);
  const forms = trends ? trends.by_day.reduce((s, d) => s + d.forms, 0) : 0;
  const leads = trends ? trends.by_day.reduce((s, d) => s + d.leads, 0) : 0;
  const booked = trends ? trends.by_day.reduce((s, d) => s + d.booked, 0) : 0;
  const won = trends ? trends.by_day.reduce((s, d) => s + d.won_cents, 0) : 0;

  return (
    <PageContainer>
      <PageHeader
        title="Analytics"
        description={`${shortDay(from)} to ${shortDay(to)}. Built from your own website, leads and bookings.`}
        actions={
          <nav aria-label="Period" className="flex gap-1">
            {INSIGHT_PERIODS.map((p) => (
              <Link
                key={p}
                href={`/app/${slug}/analytics?days=${p}`}
                aria-current={p === days ? "page" : undefined}
                className={cn("rounded-md border px-3 py-1.5 text-label", p === days ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted")}
              >
                {p} days
              </Link>
            ))}
          </nav>
        }
      />
      <div className="grid gap-6">
        {pair && (
          <Card>
            <CardHeader>
              <CardTitle>Your numbers</CardTitle>
              <CardDescription>The last {days} days, compared with the {days} days before.</CardDescription>
            </CardHeader>
            <CardContent>
              <MetricTiles current={pair.current} previous={pair.previous} />
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Website visits</CardTitle>
            <CardDescription>
              {traffic.views.toLocaleString("en-US")} page views on your live website. Counted without cookies; visitors who ask not to be tracked are left out.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            {traffic.views === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-body text-muted-foreground">
                No visits counted in this period yet. Visits are counted from the day this feature went live, on published websites only.
              </p>
            ) : (
              <DayColumns data={traffic.by_day.map((d) => ({ day: d.day, value: d.views }))} label="Page views" />
            )}
            <div className="grid gap-6 md:grid-cols-2">
              <div className="grid content-start gap-3">
                <p className="text-label font-semibold">Most viewed pages</p>
                <BarList rows={traffic.top_pages.map((p) => ({ key: p.path, label: p.path, value: p.views }))} empty="No page views yet." />
              </div>
              <div className="grid content-start gap-3">
                <p className="text-label font-semibold">Where visitors came from</p>
                <BarList
                  rows={traffic.top_sources.map((s) => ({ key: `${s.source}|${s.medium}`, label: sourceLabel(s.source, s.medium), value: s.views }))}
                  empty="No visits yet."
                />
              </div>
            </div>
            {traffic.top_campaigns.length > 0 && (
              <div className="grid content-start gap-3">
                <p className="text-label font-semibold">Campaigns (from utm_campaign links)</p>
                <BarList rows={traffic.top_campaigns.map((c) => ({ key: c.campaign, label: c.campaign, value: c.views }))} empty="" />
              </div>
            )}
          </CardContent>
        </Card>

        {trends ? (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Leads and bookings by day</CardTitle>
                <CardDescription>
                  {leads.toLocaleString("en-US")} new leads, {booked.toLocaleString("en-US")} appointments booked and {money(won)} won.
                  {traffic.views > 0 && ` ${forms.toLocaleString("en-US")} website enquiries, about ${Math.round((1000 * forms) / traffic.views) / 10}% of page views.`}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-8 lg:grid-cols-2">
                <div className="grid gap-2">
                  <p className="text-label font-semibold">New leads</p>
                  <DayColumns data={trends.by_day.map((d) => ({ day: d.day, value: d.leads }))} label="New leads" />
                </div>
                <div className="grid gap-2">
                  <p className="text-label font-semibold">Appointments booked</p>
                  <DayColumns data={trends.by_day.map((d) => ({ day: d.day, value: d.booked }))} label="Appointments booked" />
                </div>
                <div className="grid gap-2">
                  <p className="text-label font-semibold">Value won</p>
                  <DayColumns data={trends.by_day.map((d) => ({ day: d.day, value: d.won_cents }))} label="Value won" format={money} />
                </div>
                <div className="grid gap-2">
                  <p className="text-label font-semibold">Website enquiries</p>
                  <DayColumns data={trends.by_day.map((d) => ({ day: d.day, value: d.forms }))} label="Website enquiries" />
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Pipeline right now</CardTitle>
                  <CardDescription>Leads in each stage of your main pipeline today.</CardDescription>
                </CardHeader>
                <CardContent>
                  <BarList
                    rows={trends.pipeline.map((s) => ({ key: s.stage, label: `${s.stage}${STAGE_KIND[s.kind] ?? ""}`, value: s.count }))}
                    empty="No pipeline set up yet."
                  />
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Enquiries by page</CardTitle>
                  <CardDescription>Which website pages your contact forms were sent from.</CardDescription>
                </CardHeader>
                <CardContent>
                  <BarList rows={trends.forms_by_page.map((f) => ({ key: f.page, label: f.page || "Unknown page", value: f.count }))} empty="No website enquiries in this period." />
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Automations</CardTitle>
                <CardDescription>Runs started in this period.</CardDescription>
              </CardHeader>
              <CardContent>
                {trends.automations.length === 0 ? (
                  <p className="text-label text-muted-foreground">No automation runs in this period.</p>
                ) : (
                  <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-label">
                      <thead className="bg-muted text-left">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Automation</th>
                          <th className="px-3 py-2 text-right font-semibold">Runs</th>
                          <th className="px-3 py-2 text-right font-semibold">Finished</th>
                          <th className="px-3 py-2 text-right font-semibold">Stopped or failed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {trends.automations.map((a) => (
                          <tr key={a.name} className="border-t">
                            <td className="px-3 py-2">{a.name}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{a.runs}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{a.done}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{a.stopped}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Leads, bookings and money</CardTitle>
              <CardDescription>These numbers are only shown to owners and admins.</CardDescription>
            </CardHeader>
          </Card>
        )}
      </div>
    </PageContainer>
  );
}
