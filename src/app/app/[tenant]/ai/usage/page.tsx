import type { Metadata } from "next";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDay } from "@/lib/crm";
import { roleAtLeast } from "@/server/auth/roles";
import { formatCredits } from "@/server/ai/credits";
import { FEATURES } from "@/server/ai/features";
import { getAiBalance } from "@/server/services/ai";
import * as aiActions from "@/server/services/ai-actions";
import { listMembers } from "@/server/services/crm";
import { AiTabs } from "../forms";
import { DemoPlaceholder, aiPageContext } from "../shared";

export const metadata: Metadata = { title: "AI usage and credits" };

type Totals = { key: string; label: string; requests: number; units: number };

function sumBy<T>(rows: T[], key: (r: T) => string, label: (k: string) => string, units: (r: T) => number): Totals[] {
  const m = new Map<string, Totals>();
  for (const r of rows) {
    const k = key(r);
    const t = m.get(k) ?? { key: k, label: label(k), requests: 0, units: 0 };
    t.requests += 1;
    t.units += units(r);
    m.set(k, t);
  }
  return [...m.values()].sort((a, b) => b.units - a.units || b.requests - a.requests);
}

function TotalsTable({ caption, rows, first }: { caption: string; rows: Totals[]; first: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{caption}</CardTitle>
        <CardDescription>Last 30 days.</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-label text-muted-foreground">No AI use yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{first}</TableHead>
                <TableHead className="text-right">Requests</TableHead>
                <TableHead className="text-right">Credits</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.key}>
                  <TableCell>{r.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.requests.toLocaleString("en-US")}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCredits(r.units)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export default async function AiUsagePage({ params }: PageProps<"/app/[tenant]/ai/usage">) {
  const { tenant: slug } = await params;
  const ctx = await aiPageContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const admin = roleAtLeast(ctx.role, "admin");
  const tz = ctx.tenant.timezone;
  const [balance, requests, members] = await Promise.all([
    getAiBalance(ctx.tenant.id),
    admin ? aiActions.listAiRequests(ctx.tenant.id, { sinceDays: 30, limit: 5000 }) : Promise.resolve([]),
    admin ? listMembers(ctx.tenant.id) : Promise.resolve([]),
  ]);
  const used = requests.filter((r) => r.status !== "rejected");
  const names = new Map(members.map((m) => [m.id, m.name]));
  const byFeature = sumBy(used, (r) => r.feature, (k) => (FEATURES as Record<string, { label: string }>)[k]?.label ?? k, (r) => r.credit_units);
  const byPerson = sumBy(
    used,
    (r) => (r.actor_type === "user" ? r.user_id ?? "?" : r.actor_type),
    (k) => (k === "system" ? "Automatic" : k === "platform" ? "Nexora support" : names.get(k) ?? "Former team member"),
    (r) => r.credit_units,
  );
  const granted = balance?.periodGrantedUnits ?? 0;
  const allowanceLeft = balance?.allowanceUnits ?? 0;
  const pct = granted > 0 ? Math.min(100, Math.round(((granted - allowanceLeft) / granted) * 100)) : 0;

  return (
    <PageContainer>
      <PageHeader title="AI" description="Credits pay for AI. A request only runs when there are enough credits for it, so you never get a surprise bill." />
      <AiTabs />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{balance ? `${formatCredits(balance.availableUnits)} credits available` : "Credits"}</CardTitle>
            <CardDescription>
              Each AI button shows about how many credits it uses. Requests hold a little more while they run and give back what they didn&apos;t use.
            </CardDescription>
          </CardHeader>
          {admin && balance && (
            <CardContent className="grid gap-4">
              {granted > 0 ? (
                <div className="grid gap-2">
                  <div className="flex flex-wrap justify-between gap-2 text-label">
                    <span>This month&apos;s plan credits</span>
                    <span className="tabular-nums">{formatCredits(granted - allowanceLeft)} of {formatCredits(granted)} used</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Plan credits used">
                    <div className="h-full rounded-full bg-info" style={{ width: `${pct}%` }} />
                  </div>
                  {balance.periodEnd && <p className="text-caption text-muted-foreground">Refills on {formatDay(balance.periodEnd, tz)}. Unused plan credits don&apos;t carry over.</p>}
                </div>
              ) : (
                <p className="text-label text-muted-foreground">No plan credits this month yet.</p>
              )}
              <dl className="grid gap-2 text-label sm:grid-cols-3">
                <div><dt className="text-muted-foreground">Extra credits</dt><dd className="tabular-nums">{formatCredits(balance.lotUnits ?? 0)}</dd></div>
                <div><dt className="text-muted-foreground">Held by running requests</dt><dd className="tabular-nums">{formatCredits(balance.heldUnits ?? 0)}</dd></div>
                <div>
                  <dt className="text-muted-foreground">Extra credits expire</dt>
                  <dd>{balance.nextLotExpiry ? formatDay(balance.nextLotExpiry, tz) : "—"}</dd>
                </div>
              </dl>
              <p className="text-caption text-muted-foreground">Buying extra credits isn&apos;t available yet. Contact Nexora if you run low.</p>
            </CardContent>
          )}
        </Card>
        {admin && (
          <div className="grid gap-6 lg:grid-cols-2">
            <TotalsTable caption="By feature" rows={byFeature} first="Feature" />
            <TotalsTable caption="By person" rows={byPerson} first="Who" />
          </div>
        )}
      </div>
    </PageContainer>
  );
}
