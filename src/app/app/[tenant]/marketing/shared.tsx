import "server-only";
import Link from "next/link";
import { Hammer } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { PERIODS, type CampaignStatus, type PeriodKey } from "@/lib/marketing/campaigns";
import { getWorkspaceContext } from "@/lib/workspace";
import { cn } from "@/lib/utils";
import { MarketingTabs } from "./tabs";
import type { ComingSection } from "./tab-list";

export const MARKETING_PLANNED = ["campaigns", "tracked links", "lead sources", "ad spend and return", "social, email and text campaigns"];

/** The business for a marketing page, or null for the demo workspace. */
export async function marketingContext(slug: string) {
  const ws = await getWorkspaceContext(slug);
  return ws?.tenant ?? null;
}

export function DemoPlaceholder() {
  return <SectionPlaceholder segment="marketing" plannedFeatures={MARKETING_PLANNED} />;
}

export function MarketingPage({ description, actions, children }: { description: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <PageContainer className="max-w-6xl">
      <PageHeader title="Marketing" description={description} actions={actions} />
      <MarketingTabs />
      {children}
    </PageContainer>
  );
}

export const STATUS_TONE: Record<CampaignStatus, StatusTone> = { draft: "neutral", active: "success", paused: "warning", ended: "neutral" };

export function CampaignStatusBadge({ status, label }: { status: CampaignStatus; label: string }) {
  return <StatusBadge tone={STATUS_TONE[status]}>{label}</StatusBadge>;
}

const PERIOD_LABELS: Record<PeriodKey, string> = { "30d": "30 days", "90d": "90 days", "365d": "12 months" };

/** Links that switch the report period (kept in the URL so it can be shared). */
export function PeriodPicker({ href, current }: { href: string; current: PeriodKey }) {
  return (
    <div role="group" aria-label="Period" className="inline-flex rounded-md border bg-card p-0.5 shadow-xs">
      {(Object.keys(PERIODS) as PeriodKey[]).map((k) => (
        <Link
          key={k}
          href={`${href}?period=${k}`}
          aria-current={k === current ? "page" : undefined}
          className={cn(
            "rounded px-3 py-1.5 text-label font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40",
            k === current ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {PERIOD_LABELS[k]}
        </Link>
      ))}
    </div>
  );
}

export function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="gap-0 p-4">
      <p className="truncate text-label font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-[1.5rem] font-semibold leading-none tracking-tight tabular">{value}</p>
      {hint && <p className="mt-2 text-caption text-muted-foreground">{hint}</p>}
    </Card>
  );
}

/** A tab whose phase isn't built yet: what it will do, what it waits on, and what works today. */
export function ComingSoon({ slug, section }: { slug: string; section: ComingSection }) {
  return (
    <div className="grid gap-4">
      <EmptyState
        icon={Hammer}
        title={`${section.title} is next on the build plan`}
        description={<>{section.description} Planned: {section.planned.join(", ")}.</>}
      />
      {(section.needs || section.today) && (
        <div className="grid gap-4 md:grid-cols-2">
          {section.today && (
            <Card>
              <CardHeader>
                <CardTitle>You can do this today</CardTitle>
                <CardDescription>{section.today.text}</CardDescription>
              </CardHeader>
              <CardContent>
                <Link href={`/app/${slug}/marketing/${section.today.href}`.replace(/\/marketing\/\.\.\//, "/")} className="text-label font-medium text-primary underline-offset-4 hover:underline">
                  Open {section.today.label}
                </Link>
              </CardContent>
            </Card>
          )}
          {section.needs && (
            <Card>
              <CardHeader>
                <CardTitle>Before it can go live</CardTitle>
                <CardDescription>{section.needs}</CardDescription>
              </CardHeader>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
