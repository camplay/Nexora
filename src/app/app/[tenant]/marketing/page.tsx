import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCents, formatPercent, formatRoas, periodRange, ratios } from "@/lib/marketing/campaigns";
import { roleAtLeast } from "@/server/auth/roles";
import * as marketing from "@/server/services/marketing";
import { CampaignTable, ChannelTable } from "./report-tables";
import { DemoPlaceholder, Kpi, MarketingPage, marketingContext, PeriodPicker } from "./shared";

export const metadata: Metadata = { title: "Marketing" };

const NEXT_UP = [
  { title: "Text and email campaigns", text: "Send promotions to customers who opted in, with delivery and click tracking." },
  { title: "Social media", text: "Schedule Facebook and Instagram posts from one calendar." },
  { title: "Ad accounts", text: "Bring in Google and Facebook ad spend automatically, next to the customers it wins." },
];

export default async function MarketingOverviewPage({ params, searchParams }: PageProps<"/app/[tenant]/marketing">) {
  const { tenant: slug } = await params;
  const ctx = await marketingContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const { period } = await searchParams;
  const range = periodRange(typeof period === "string" ? period : undefined);
  const report = await marketing.getReport(ctx.tenant.id, range.from, range.to);
  const t = report.totals;
  const x = ratios(t);
  const staff = roleAtLeast(ctx.role, "staff") && ctx.canWrite;

  return (
    <MarketingPage
      description="Where your leads come from, what they turn into, and what your marketing earns."
      actions={staff ? <Button asChild><Link href={`/app/${slug}/marketing/campaigns/new`}>New campaign</Link></Button> : undefined}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-label text-muted-foreground">
          Leads that started in this period, credited to the {report.model === "first" ? "first" : "last"} thing they clicked in the {report.window_days} days before.
        </p>
        <PeriodPicker href={`/app/${slug}/marketing`} current={range.key} />
      </div>

      <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Active campaigns" value={String(t.active_campaigns)} />
        <Kpi label="Leads" value={String(t.leads)} hint={t.leads ? `${formatPercent(t.tracked_leads / t.leads)} with a known source` : undefined} />
        <Kpi label="Booked" value={String(t.booked)} hint={x.bookedRate != null ? `${formatPercent(x.bookedRate)} of leads` : undefined} />
        <Kpi label="New customers" value={String(t.won)} hint={x.wonRate != null ? `${formatPercent(x.wonRate)} of leads` : undefined} />
        <Kpi label="Revenue from these leads" value={formatCents(t.revenue_cents)} hint="Value of won leads" />
        <Kpi label="Marketing spend" value={formatCents(t.spend_cents)} hint={t.spend_cents ? "Entered by your team" : "None entered yet"} />
        <Kpi label="Cost per lead" value={formatCents(x.cpl)} hint={x.cac != null ? `${formatCents(x.cac)} per customer` : undefined} />
        <Kpi label="Return on spend" value={formatRoas(x.roas)} hint={x.roas != null ? "Revenue for each $1 spent" : undefined} />
      </div>

      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Campaigns</CardTitle>
            <CardDescription>Active campaigns and any campaign that brought in leads in this period.</CardDescription>
          </CardHeader>
          <CardContent><CampaignTable rows={report.campaigns} slug={slug} /></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Where leads came from</CardTitle>
            <CardDescription>Website forms and bookings record the ad, post, email or site that sent the visitor. Phone and referral leads count by their source.</CardDescription>
          </CardHeader>
          <CardContent><ChannelTable rows={report.channels} /></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Coming next to Marketing</CardTitle>
            <CardDescription>Website traffic, email, text and social results join this page as each part is built.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-3 md:grid-cols-3">
              {NEXT_UP.map((n) => (
                <li key={n.title} className="rounded-lg border p-4">
                  <p className="font-medium">{n.title}</p>
                  <p className="mt-1 text-label text-muted-foreground">{n.text}</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </MarketingPage>
  );
}
