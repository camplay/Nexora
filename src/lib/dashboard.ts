import { formatMoney } from "@/lib/crm";
import { addDays } from "@/lib/reports";

/** Pure helpers for the Overview (business home). Shared by the service, the UI and tests. */

export type Kpi = {
  key: "new_leads" | "booked" | "won_value" | "visits";
  label: string;
  value: number;
  previous: number | null;
  format: "count" | "money";
};

export type PipelineSnapshot = {
  stages: { id: string; name: string; count: number; valueCents: number }[];
  open: number;
  openValueCents: number;
} | null;

/** Every day in the range, with zero for days that had nothing (the report skips them). */
export function fillDays(from: string, days: number, points: { day: string; value: number }[]) {
  const byDay = new Map(points.map((p) => [p.day, p.value]));
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i);
    return { day, value: byDay.get(day) ?? 0 };
  });
}

export function summarizePipeline(
  stages: { id: string; name: string; kind: string }[],
  leads: { stage_id: string; value_cents: number | null }[],
): NonNullable<PipelineSnapshot> {
  const open = stages.filter((s) => s.kind === "open").map((s) => ({ id: s.id, name: s.name, count: 0, valueCents: 0 }));
  const byId = new Map(open.map((s) => [s.id, s]));
  for (const l of leads) {
    const s = byId.get(l.stage_id);
    if (!s) continue;
    s.count += 1;
    s.valueCents += l.value_cents ?? 0;
  }
  return { stages: open, open: open.reduce((n, s) => n + s.count, 0), openValueCents: open.reduce((n, s) => n + s.valueCents, 0) };
}

export function formatKpi(k: Pick<Kpi, "value" | "format">) {
  return k.format === "money" ? formatMoney(k.value, { whole: true }) : k.value.toLocaleString("en-US");
}

/** Change against the previous period in words; null when there is nothing to compare. */
export function kpiChange(k: Pick<Kpi, "value" | "previous" | "format">): { text: string; up: boolean | null } | null {
  if (k.previous == null) return null;
  const diff = k.value - k.previous;
  if (diff === 0) return { text: "Same as the 30 days before", up: null };
  const abs = formatKpi({ value: Math.abs(diff), format: k.format });
  return { text: `${diff > 0 ? "+" : "−"}${abs} vs the 30 days before`, up: diff > 0 };
}
