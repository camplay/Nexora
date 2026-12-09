import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CHANNEL_LABELS, formatCents, periodRange } from "@/lib/marketing/campaigns";
import { roleAtLeast } from "@/server/auth/roles";
import * as marketing from "@/server/services/marketing";
import { DeleteSpendButton, SettingsForm, SpendForm } from "../forms";
import { CampaignTable, ChannelTable } from "../report-tables";
import { DemoPlaceholder, MarketingPage, marketingContext, PeriodPicker } from "../shared";

export const metadata: Metadata = { title: "Analytics · Marketing" };

const monthLabel = (m: string) => new Date(`${m}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });

export default async function MarketingAnalyticsPage({ params, searchParams }: PageProps<"/app/[tenant]/marketing/analytics">) {
  const { tenant: slug } = await params;
  const ctx = await marketingContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const { period } = await searchParams;
  const range = periodRange(typeof period === "string" ? period : "90d");
  const admin = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const [report, spend, settings, campaigns] = await Promise.all([
    marketing.getReport(ctx.tenant.id, range.from, range.to),
    marketing.listSpend(ctx.tenant.id),
    marketing.getSettings(ctx.tenant.id),
    marketing.listCampaigns(ctx.tenant.id),
  ]);
  const names = new Map(campaigns.map((c) => [c.id, c.name]));
  const thisMonth = new Date().toISOString().slice(0, 7);

  return (
    <MarketingPage description="Which channels and campaigns bring in customers and revenue, not just clicks.">
      <div className="mb-4 flex flex-wrap items-center justify-end gap-3">
        <PeriodPicker href={`/app/${slug}/marketing/analytics`} current={range.key} />
      </div>
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>By channel</CardTitle>
            <CardDescription>Leads that started in this period. &ldquo;Not tracked&rdquo; means a lead added by hand with no campaign or website visit behind it.</CardDescription>
          </CardHeader>
          <CardContent><ChannelTable rows={report.channels} /></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>By campaign</CardTitle>
          </CardHeader>
          <CardContent><CampaignTable rows={report.campaigns} slug={slug} /></CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Marketing spend</CardTitle>
            <CardDescription>
              Until ad accounts are connected, enter what you spend each month so cost per lead and return on spend can be worked out.
              Ad platforms always bill your own account; Nexora never pays or charges for ads.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            {spend.length === 0 ? (
              <p className="text-label text-muted-foreground">No spend entered yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Month</TableHead>
                      <TableHead>Channel</TableHead>
                      <TableHead>Campaign</TableHead>
                      <TableHead>Note</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      {admin && <TableHead><span className="sr-only">Delete</span></TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {spend.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>{monthLabel(s.month)}</TableCell>
                        <TableCell>{CHANNEL_LABELS[s.channel as keyof typeof CHANNEL_LABELS] ?? s.channel}</TableCell>
                        <TableCell>{s.campaign_id ? names.get(s.campaign_id) : <span className="text-muted-foreground">None</span>}</TableCell>
                        <TableCell className="text-muted-foreground">{s.note}</TableCell>
                        <TableCell className="text-right tabular">{formatCents(s.amount_cents, { exact: true })}</TableCell>
                        {admin && <TableCell className="w-10"><DeleteSpendButton tenant={slug} id={s.id} label={`${monthLabel(s.month)} spend`} /></TableCell>}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            {admin && (
              <div className="rounded-lg border bg-muted/30 p-4">
                <h3 className="mb-1 font-medium">Add spend not tied to a campaign</h3>
                <p className="mb-3 text-label text-muted-foreground">For campaign costs, add them on the campaign&apos;s page.</p>
                <SpendForm tenant={slug} thisMonth={thisMonth} />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>How leads are credited</CardTitle>
            <CardDescription>
              Your website remembers how a visitor arrived for the rest of their visit, without cookies, and saves it with their form or booking.
              A lead is credited to one click: the first or the last, within the days below.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {admin ? (
              <SettingsForm tenant={slug} windowDays={settings.windowDays} model={settings.model} />
            ) : (
              <p className="text-label">
                Credit goes to the {settings.model} click within {settings.windowDays} days. Owners and admins can change this.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </MarketingPage>
  );
}
