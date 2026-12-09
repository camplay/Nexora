import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";
import { formatCredits } from "@/server/ai/credits";
import { FEATURES } from "@/server/ai/features";
import { ECONOMICS_PERIODS, getAiEconomics, parsePeriod, unitsToMicroUsd } from "@/server/services/ai-economics";
import { formatDateTime } from "../status";

export const metadata = { title: "AI economics" };

const usd = (micro: number) => {
  const d = micro / 1_000_000;
  return `$${d.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(d) < 1 ? 4 : 2 })}`;
};
const pct = (n: number, d: number) => (d > 0 ? `${Math.round((100 * n) / d)}%` : "None");
const featureLabel = (key: string) => (FEATURES as Record<string, { label: string } | undefined>)[key]?.label ?? key;
const REASONS: Record<string, string> = {
  insufficient_credits: "Not enough credits",
  ai_off: "AI switched off by the business",
  ai_off_platform: "AI switched off by Nexora",
  feature_off: "Feature switched off",
  business_inactive: "Business not active",
  billing_hold: "Billing hold",
  rate_limited: "Too many requests a minute",
  daily_limit: "Daily limit reached",
  busy: "Too many running at once",
  abandoned: "Never finished",
  timeout: "Timed out",
  overloaded: "Anthropic overloaded",
};

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-title tabular-nums">{value}</CardTitle>
        {note && <p className="text-caption text-muted-foreground">{note}</p>}
      </CardHeader>
    </Card>
  );
}

export default async function AiEconomicsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const days = parsePeriod((await searchParams).days);
  const e = await getAiEconomics(days);
  const t = e.totals;
  const value = unitsToMicroUsd(t.credit_units);
  const margin = value - t.customer_cost;
  const maxDaily = Math.max(1, ...e.daily.map((d) => d.cost));

  return (
    <PageContainer>
      <PageHeader
        title="AI economics"
        description="What AI costs Nexora and what businesses used, for platform owners only. Businesses never see provider cost."
        actions={
          <nav aria-label="Period" className="flex gap-1">
            {ECONOMICS_PERIODS.map((p) => (
              <Link
                key={p}
                href={`/admin/ai?days=${p}`}
                aria-current={p === days ? "page" : undefined}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-label",
                  p === days ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted",
                )}
              >
                {p} days
              </Link>
            ))}
          </nav>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Provider cost (businesses)" value={usd(t.customer_cost)} note={`${t.requests.toLocaleString()} requests`} />
        <Stat label="Credits used, at credit price" value={usd(value)} note={`${formatCredits(t.credit_units)} credits`} />
        <Stat label="Margin" value={usd(margin)} note={`${pct(margin, value)} of credit value`} />
        <Stat label="Internal cost (Nexora staff)" value={usd(t.internal_cost)} note="Platform admin use, not charged" />
      </div>
      <p className="mt-2 text-caption text-muted-foreground">
        Until Stripe billing is live there is no AI revenue yet. Credit value is what businesses would pay for the credits they used (1 credit = $0.01).
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Succeeded" value={t.succeeded.toLocaleString()} note={pct(t.succeeded, t.requests)} />
        <Stat label="Failed" value={t.failed.toLocaleString()} note={`Cost ${usd(t.failure_cost)}`} />
        <Stat label="Refused before running" value={t.rejected.toLocaleString()} note="No provider cost" />
        <Stat
          label="Ran past their hold"
          value={t.settled_at_cap.toLocaleString()}
          note={`${formatCredits(t.uncovered_units)} credits Nexora absorbed`}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Daily provider cost</CardTitle>
            <CardDescription>UTC days, every request.</CardDescription>
          </CardHeader>
          <CardContent>
            {e.daily.length === 0 ? (
              <p className="text-label text-muted-foreground">No AI use in this period.</p>
            ) : (
              <ul className="grid gap-1.5">
                {e.daily.map((d) => (
                  <li key={d.day} className="grid grid-cols-[6rem_1fr_5.5rem] items-center gap-3 text-label">
                    <span className="tabular-nums text-muted-foreground">{d.day.slice(5)}</span>
                    <span className="h-2 rounded-full bg-muted" aria-hidden>
                      <span className="block h-2 rounded-full bg-chart-1" style={{ width: `${Math.max(2, (100 * d.cost) / maxDaily)}%` }} />
                    </span>
                    <span className="text-right tabular-nums">{usd(d.cost)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Credits handed out</CardTitle>
            <CardDescription>Allowances, packs and adjustments in this period.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-body">
              <dt className="text-muted-foreground">Monthly allowances</dt>
              <dd className="tabular-nums">{formatCredits(e.granted_units.allowance)}</dd>
              <dt className="text-muted-foreground">Credit packs and grants</dt>
              <dd className="tabular-nums">{formatCredits(e.granted_units.lots)}</dd>
              <dt className="text-muted-foreground">Adjustments</dt>
              <dd className="tabular-nums">
                {e.granted_units.adjustments < 0 ? "-" : ""}
                {formatCredits(Math.abs(e.granted_units.adjustments))}
              </dd>
            </dl>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>By business</CardTitle>
          <CardDescription>Highest provider cost first.</CardDescription>
        </CardHeader>
        <CardContent>
          {e.by_tenant.length === 0 ? (
            <p className="text-label text-muted-foreground">No AI use in this period.</p>
          ) : (
            <Table stack>
              <TableHeader>
                <TableRow>
                  <TableHead>Business</TableHead><TableHead>Plan</TableHead><TableHead>Requests</TableHead>
                  <TableHead>Provider cost</TableHead><TableHead>Credits used</TableHead><TableHead>Margin</TableHead><TableHead>Allowance used</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {e.by_tenant.map((b) => {
                  const customer = b.cost - b.internal_cost;
                  const m = unitsToMicroUsd(b.credit_units) - customer;
                  return (
                    <TableRow key={b.tenant_id}>
                      <TableCell><Link href={`/admin/tenants/${b.tenant_id}`} className="underline underline-offset-4">{b.name}</Link></TableCell>
                      <TableCell>{b.plan ?? "None"}</TableCell>
                      <TableCell className="tabular-nums">{b.requests.toLocaleString()}</TableCell>
                      <TableCell className="tabular-nums">{usd(b.cost)}{b.internal_cost > 0 && <span className="block text-caption text-muted-foreground">{usd(b.internal_cost)} internal</span>}</TableCell>
                      <TableCell className="tabular-nums">{formatCredits(b.credit_units)}</TableCell>
                      <TableCell className={cn("tabular-nums", m < 0 && "text-destructive")}>{usd(m)}</TableCell>
                      <TableCell className="tabular-nums">{b.allowance_used_pct == null ? "None" : `${b.allowance_used_pct}%`}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>By feature</CardTitle>
          <CardDescription>Average cost per request that ran. Use this to check credit prices against real cost.</CardDescription>
        </CardHeader>
        <CardContent>
          {e.by_feature.length === 0 ? (
            <p className="text-label text-muted-foreground">No AI use in this period.</p>
          ) : (
            <Table stack>
              <TableHeader>
                <TableRow>
                  <TableHead>Feature</TableHead><TableHead>Requests</TableHead><TableHead>Provider cost</TableHead>
                  <TableHead>Average cost</TableHead><TableHead>Average credits</TableHead><TableHead>Expected credits</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {e.by_feature.map((f) => {
                  const expected = (FEATURES as Record<string, { typicalCredits: number } | undefined>)[f.feature]?.typicalCredits;
                  return (
                    <TableRow key={f.feature}>
                      <TableCell>{featureLabel(f.feature)}</TableCell>
                      <TableCell className="tabular-nums">{f.requests.toLocaleString()}</TableCell>
                      <TableCell className="tabular-nums">{usd(f.cost)}</TableCell>
                      <TableCell className="tabular-nums">{usd(f.avg_cost)}</TableCell>
                      <TableCell className="tabular-nums">{formatCredits(f.avg_credit_units)}</TableCell>
                      <TableCell className="tabular-nums">{expected == null ? "None" : expected.toLocaleString()}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Why requests didn&apos;t run</CardTitle>
            <CardDescription>Refusals and failures, most common first.</CardDescription>
          </CardHeader>
          <CardContent>
            {e.reasons.length === 0 ? (
              <p className="text-label text-muted-foreground">Every request ran.</p>
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Reason</TableHead><TableHead>Count</TableHead><TableHead>Cost</TableHead></TableRow></TableHeader>
                <TableBody>
                  {e.reasons.map((r) => (
                    <TableRow key={`${r.status}-${r.reason}`}>
                      <TableCell>
                        <span className="inline-flex items-center gap-2">
                          <StatusBadge tone={r.status === "rejected" ? "neutral" : "danger"}>{r.status === "rejected" ? "Refused" : "Failed"}</StatusBadge>
                          {REASONS[r.reason] ?? r.reason}
                        </span>
                      </TableCell>
                      <TableCell className="tabular-nums">{r.count.toLocaleString()}</TableCell>
                      <TableCell className="tabular-nums">{usd(r.cost)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Close to their allowance</CardTitle>
            <CardDescription>Businesses that have used 80% or more of this month&apos;s credits.</CardDescription>
          </CardHeader>
          <CardContent>
            {e.near_limit.length === 0 ? (
              <p className="text-label text-muted-foreground">No business is close to its limit.</p>
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Business</TableHead><TableHead>Used</TableHead><TableHead>Days left</TableHead></TableRow></TableHeader>
                <TableBody>
                  {e.near_limit.map((n) => (
                    <TableRow key={n.tenant_id}>
                      <TableCell><Link href={`/admin/tenants/${n.tenant_id}`} className="underline underline-offset-4">{n.name}</Link></TableCell>
                      <TableCell className="tabular-nums">{n.used_pct}%</TableCell>
                      <TableCell className="tabular-nums">{n.days_left}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Most expensive requests</CardTitle>
          <CardDescription>The 50 costliest in this period, to spot runaway prompts.</CardDescription>
        </CardHeader>
        <CardContent>
          {e.top_requests.length === 0 ? (
            <p className="text-label text-muted-foreground">No costed requests in this period.</p>
          ) : (
            <Table stack>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead><TableHead>Business</TableHead><TableHead>Feature</TableHead><TableHead>Model</TableHead>
                  <TableHead>Tokens in / out</TableHead><TableHead>Cost</TableHead><TableHead>Credits</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {e.top_requests.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="tabular-nums">{formatDateTime(r.created_at)}</TableCell>
                    <TableCell>{r.tenant}</TableCell>
                    <TableCell>{featureLabel(r.feature)}</TableCell>
                    <TableCell>{r.model}</TableCell>
                    <TableCell className="tabular-nums">
                      {(r.input + r.cache_read + r.cache_write).toLocaleString()} / {r.output.toLocaleString()}
                      {r.cache_read > 0 && <span className="block text-caption text-muted-foreground">{r.cache_read.toLocaleString()} from cache</span>}
                    </TableCell>
                    <TableCell className="tabular-nums">{usd(r.cost)}</TableCell>
                    <TableCell className="tabular-nums">{formatCredits(r.credit_units)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Cost check against Anthropic</CardTitle>
          <CardDescription>
            Each day, what Nexora recorded next to what Anthropic billed. This fills in once an Anthropic Admin API key is added; until then it stays empty.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {e.reconciliation.length === 0 ? (
            <p className="text-label text-muted-foreground">No checks yet.</p>
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Day</TableHead><TableHead>Anthropic</TableHead><TableHead>Nexora recorded</TableHead><TableHead>Difference</TableHead></TableRow></TableHeader>
              <TableBody>
                {e.reconciliation.map((r) => (
                  <TableRow key={r.day}>
                    <TableCell className="tabular-nums">{r.day}</TableCell>
                    <TableCell className="tabular-nums">{usd(r.reported)}</TableCell>
                    <TableCell className="tabular-nums">{usd(r.recorded)}</TableCell>
                    <TableCell className={cn("tabular-nums", Math.abs(r.difference) > Math.max(10_000, r.reported * 0.05) && "text-destructive")}>{usd(r.difference)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
