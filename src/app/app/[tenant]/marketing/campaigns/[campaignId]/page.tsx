import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { publicEnv } from "@/env";
import { CHANNEL_LABELS, formatCents, formatRoas, periodRange, ratios, STATUS_LABELS, trackedUrl } from "@/lib/marketing/campaigns";
import { roleAtLeast } from "@/server/auth/roles";
import * as marketing from "@/server/services/marketing";
import {
  CampaignForm, CopyButton, CreditLeadForm, DeleteCampaignButton, DeleteLinkButton, DeleteSpendButton, LinkForm, SpendForm, StatusButton,
} from "../../forms";
import { CampaignStatusBadge, DemoPlaceholder, Kpi, MarketingPage, marketingContext } from "../../shared";

export const metadata: Metadata = { title: "Campaign · Marketing" };

const monthLabel = (m: string) => new Date(`${m}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });

export default async function CampaignPage({ params }: PageProps<"/app/[tenant]/marketing/campaigns/[campaignId]">) {
  const { tenant: slug, campaignId } = await params;
  const ctx = await marketingContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  if (!/^[0-9a-f-]{36}$/.test(campaignId)) notFound();
  const campaign = await marketing.getCampaign(ctx.tenant.id, campaignId);
  if (!campaign) notFound();

  const staff = roleAtLeast(ctx.role, "staff") && ctx.canWrite;
  const admin = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const range = periodRange("365d");
  const [links, spend, report, site, leads] = await Promise.all([
    marketing.listLinks(ctx.tenant.id, campaign.id),
    marketing.listSpend(ctx.tenant.id, campaign.id),
    marketing.getReport(ctx.tenant.id, range.from, range.to),
    staff ? marketing.websiteUrl(ctx.tenant.id, publicEnv.NEXT_PUBLIC_SITE_URL) : Promise.resolve("https://"),
    staff ? marketing.recentLeads(ctx.tenant.id) : Promise.resolve([]),
  ]);
  const row = report.campaigns.find((c) => c.id === campaign.id) ?? { leads: 0, booked: 0, won: 0, revenue_cents: 0, spend_cents: 0 };
  const x = ratios(row);
  const thisMonth = new Date().toISOString().slice(0, 7);

  return (
    <MarketingPage
      description={`${campaign.name}: its links, what it cost and what it brought in.`}
      actions={<Button asChild variant="outline"><Link href={`/app/${slug}/marketing/campaigns`}>All campaigns</Link></Button>}
    >
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h2 className="text-heading">{campaign.name}</h2>
        <CampaignStatusBadge status={campaign.status} label={STATUS_LABELS[campaign.status]} />
        {staff && campaign.status === "active" && <StatusButton tenant={slug} id={campaign.id} status="paused" label="Pause tracking" />}
        {staff && (campaign.status === "paused" || campaign.status === "draft") && <StatusButton tenant={slug} id={campaign.id} status="active" label="Mark active" variant="default" />}
        {staff && campaign.status !== "ended" && <StatusButton tenant={slug} id={campaign.id} status="ended" label="End campaign" />}
      </div>

      <section aria-labelledby="results" className="mb-8">
        <h2 id="results" className="mb-3 text-label font-medium text-muted-foreground">Last 12 months</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Kpi label="Leads" value={String(row.leads)} />
          <Kpi label="Booked" value={String(row.booked)} />
          <Kpi label="New customers" value={String(row.won)} />
          <Kpi label="Revenue" value={formatCents(row.revenue_cents)} hint={row.spend_cents ? `${formatCents(row.spend_cents)} spent` : undefined} />
          <Kpi label="Return on spend" value={formatRoas(x.roas)} hint={x.cpl != null ? `${formatCents(x.cpl)} per lead` : undefined} />
        </div>
      </section>

      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Tracked links</CardTitle>
            <CardDescription>Use a different link in each place you share this campaign. Visitors who arrive through one and then send a form or book are credited here.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            {links.length === 0 ? (
              <p className="text-label text-muted-foreground">No links yet.</p>
            ) : (
              <ul className="grid gap-3">
                {links.map((l) => {
                  const url = trackedUrl(l, campaign.slug);
                  return (
                    <li key={l.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_auto] sm:items-center">
                      <div className="min-w-0">
                        <p className="font-medium">{l.label}</p>
                        <p className="truncate font-mono text-caption text-muted-foreground" title={url}>{url}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <CopyButton text={url} label={`Copy link ${l.label}`} />
                        {staff && <DeleteLinkButton tenant={slug} id={l.id} label={l.label} />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {staff && (
              <div className="rounded-lg border bg-muted/30 p-4">
                <h3 className="mb-3 font-medium">Add a link</h3>
                <LinkForm tenant={slug} campaignId={campaign.id} defaultDestination={site} />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Spend</CardTitle>
            <CardDescription>What this campaign cost each month: ad bills, printing, boosts. It is only used for your reports; Nexora never charges it.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            {spend.length === 0 ? (
              <p className="text-label text-muted-foreground">No spend entered.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead>Channel</TableHead>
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
                      <TableCell className="text-muted-foreground">{s.note}</TableCell>
                      <TableCell className="text-right tabular">{formatCents(s.amount_cents, { exact: true })}</TableCell>
                      {admin && <TableCell className="w-10"><DeleteSpendButton tenant={slug} id={s.id} label={`${monthLabel(s.month)} spend`} /></TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {admin ? (
              <div className="rounded-lg border bg-muted/30 p-4">
                <h3 className="mb-3 font-medium">Add spend</h3>
                <SpendForm tenant={slug} campaignId={campaign.id} defaultChannel={campaign.channel} thisMonth={thisMonth} />
              </div>
            ) : (
              <p className="text-label text-muted-foreground">Owners and admins enter spend.</p>
            )}
          </CardContent>
        </Card>

        {staff && leads.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Credit a lead by hand</CardTitle>
              <CardDescription>For leads that called or walked in because of this campaign, like a flyer or a sign.</CardDescription>
            </CardHeader>
            <CardContent>
              <CreditLeadForm
                tenant={slug}
                campaignId={campaign.id}
                leads={leads.map((l) => ({ value: JSON.stringify({ leadId: l.id, contactId: l.contact_id }), label: `${l.contact?.name ?? "Unknown"}: ${l.title}` }))}
              />
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Campaign details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6">
            <CampaignForm tenant={slug} campaign={campaign} editable={staff} />
            {admin && <div className="border-t pt-4"><DeleteCampaignButton tenant={slug} id={campaign.id} name={campaign.name} /></div>}
          </CardContent>
        </Card>
      </div>
    </MarketingPage>
  );
}
