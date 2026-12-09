import type { Metadata } from "next";
import Link from "next/link";
import { Megaphone } from "lucide-react";
import { EmptyState } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CHANNEL_LABELS, formatCents, GOAL_LABELS, STATUS_LABELS } from "@/lib/marketing/campaigns";
import { roleAtLeast } from "@/server/auth/roles";
import * as marketing from "@/server/services/marketing";
import { CampaignStatusBadge, DemoPlaceholder, MarketingPage, marketingContext } from "../shared";

export const metadata: Metadata = { title: "Campaigns · Marketing" };

function dates(a: string | null, b: string | null) {
  const f = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  if (a && b) return `${f(a)} to ${f(b)}`;
  if (a) return `From ${f(a)}`;
  if (b) return `Until ${f(b)}`;
  return null;
}

export default async function CampaignsPage({ params }: PageProps<"/app/[tenant]/marketing/campaigns">) {
  const { tenant: slug } = await params;
  const ctx = await marketingContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const list = await marketing.listCampaigns(ctx.tenant.id);
  const staff = roleAtLeast(ctx.role, "staff") && ctx.canWrite;
  const newButton = staff ? <Button asChild><Link href={`/app/${slug}/marketing/campaigns/new`}>New campaign</Link></Button> : undefined;

  return (
    <MarketingPage description="Group your ads, posts, emails and flyers into campaigns, with tracked links that show what each one brings in." actions={newButton}>
      {list.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No campaigns yet"
          description="Make a campaign, add a tracked link for each place you share it, and Nexora counts the leads and customers it brings in."
          action={newButton}
        />
      ) : (
        <ul className="grid gap-3">
          {list.map((c) => (
            <li key={c.id}>
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                  <div className="grid min-w-0 gap-1">
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      <Link href={`/app/${slug}/marketing/campaigns/${c.id}`} className="hover:underline">{c.name}</Link>
                      <CampaignStatusBadge status={c.status} label={STATUS_LABELS[c.status]} />
                    </CardTitle>
                    <CardDescription>
                      {[GOAL_LABELS[c.goal as keyof typeof GOAL_LABELS], CHANNEL_LABELS[c.channel as keyof typeof CHANNEL_LABELS], dates(c.starts_on, c.ends_on),
                        c.budget_cents != null ? `Budget ${formatCents(c.budget_cents)}` : null].filter(Boolean).join(" · ")}
                    </CardDescription>
                  </div>
                  <code className="rounded bg-muted px-2 py-1 text-caption text-muted-foreground">utm_campaign={c.slug}</code>
                </CardHeader>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </MarketingPage>
  );
}
