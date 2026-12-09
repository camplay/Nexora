import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { change, formatMetric, metricRows, type BusinessMetrics } from "@/lib/business-metrics";
import { cn } from "@/lib/utils";
import type { Insights } from "@/server/ai/prompts/insights";

const TONE: Record<Insights["cards"][number]["tone"], { label: string; tone: StatusTone }> = {
  good: { label: "Going well", tone: "success" },
  watch: { label: "Keep an eye on", tone: "warning" },
  problem: { label: "Needs attention", tone: "danger" },
};

export function InsightCards({ insights }: { insights: Insights }) {
  return (
    <div className="grid gap-4">
      <p className="text-body font-semibold">{insights.headline}</p>
      <ul className="grid gap-3 md:grid-cols-2">
        {insights.cards.map((c, i) => (
          <li key={i} className="grid content-start gap-2 rounded-lg border bg-card p-4">
            <StatusBadge tone={TONE[c.tone].tone}>{TONE[c.tone].label}</StatusBadge>
            <p className="text-body font-semibold">{c.title}</p>
            <p className="text-label text-muted-foreground">{c.detail}</p>
            {c.suggestion && <p className="text-label"><span className="font-semibold">Try this:</span> {c.suggestion}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The headline numbers as tiles, each with its change from the previous period. */
export function MetricTiles({ current, previous }: { current: BusinessMetrics; previous: BusinessMetrics | null }) {
  const rows = metricRows(current, previous);
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      {rows.map((r) => {
        const c = change(r);
        return (
          <div key={r.key} className="grid content-start gap-1 rounded-lg border bg-card p-4">
            <dt className="text-label text-muted-foreground">{r.label}</dt>
            <dd className="text-title tabular-nums">{formatMetric(r.value, r.format)}</dd>
            {c && (
              <dd className={cn("text-caption tabular-nums", c.good === true && "text-highlight-ink", c.good === false && "text-destructive", c.good === null && "text-muted-foreground")}>
                {c.text} vs previous period{c.good === true ? " (better)" : c.good === false ? " (worse)" : ""}
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

export function SourceList({ metrics }: { metrics: BusinessMetrics }) {
  const sources = Object.entries(metrics.leads.by_source).sort((a, b) => b[1] - a[1]);
  const LABEL: Record<string, string> = { website: "Website", phone: "Phone", referral: "Referral", manual: "Added by hand", import: "Import", other: "Other" };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <p className="mb-2 text-label font-semibold">New leads by source</p>
        {sources.length === 0 ? <p className="text-label text-muted-foreground">No new leads.</p> : (
          <ul className="grid gap-1 text-label">
            {sources.map(([s, n]) => <li key={s} className="flex justify-between gap-3"><span>{LABEL[s] ?? s}</span><span className="tabular-nums">{n}</span></li>)}
          </ul>
        )}
      </div>
      <div>
        <p className="mb-2 text-label font-semibold">Services asked about most</p>
        {metrics.leads.top_services.length === 0 ? <p className="text-label text-muted-foreground">No services named on leads.</p> : (
          <ul className="grid gap-1 text-label">
            {metrics.leads.top_services.map((s) => <li key={s.service} className="flex justify-between gap-3"><span>{s.service}</span><span className="tabular-nums">{s.count}</span></li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
