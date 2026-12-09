import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";
import { businessFacts, nowIn } from "@/server/ai/context/business";
import { AiRefusedError } from "@/server/ai/errors";
import { aiAvailable, runAi, type AiCaller } from "@/server/ai/gateway";
import { insightsSchema, insightsSystem } from "@/server/ai/prompts/insights";
import { lastWeek, metricsText, type BusinessMetrics } from "@/lib/business-metrics";

/**
 * Weekly insights for businesses that switched them on (AI settings, Automatic AI). Runs from
 * the nightly AI job. The week is Monday to Monday, UTC; a business that already has this
 * week's insights is skipped, so a missed night catches up the next day. Each run reserves
 * the business's own credits first like every other AI request; with too few credits it is
 * simply skipped.
 */

const DAY = 86_400_000;

export async function runWeeklyInsights(opts: { budgetMs: number; now?: Date }) {
  const started = Date.now();
  const result = { due: 0, written: 0, skipped: 0, failed: 0, deferred: 0 };
  if (!aiAvailable()) return result;
  const db = createServiceRoleClient();
  const { from, to } = lastWeek(opts.now);
  const { data: tenants, error } = await db.rpc("ai_weekly_insight_tenants");
  if (error) throw new Error(`ai_weekly_insight_tenants failed: ${error.message}`);
  const list = (tenants ?? []) as { tenant_id: string; timezone: string }[];
  if (!list.length) return result;
  const { data: done } = await db.from("ai_reports").select("tenant_id").eq("trigger", "weekly").eq("period_from", from.toISOString())
    .in("tenant_id", list.map((t) => t.tenant_id));
  const already = new Set((done ?? []).map((d) => d.tenant_id as string));

  for (const t of list) {
    if (already.has(t.tenant_id)) continue;
    result.due += 1;
    if (Date.now() - started > opts.budgetMs) { result.deferred += 1; continue; }
    const caller: AiCaller = { kind: "system", tenantId: t.tenant_id, trigger: { type: "weekly_insights", id: from.toISOString().slice(0, 10) } };
    try {
      const [facts, cur, prev] = await Promise.all([
        businessFacts(db, t.tenant_id),
        db.rpc("business_metrics", { p_tenant: t.tenant_id, p_from: from.toISOString(), p_to: to.toISOString() }),
        db.rpc("business_metrics", { p_tenant: t.tenant_id, p_from: new Date(from.getTime() - 7 * DAY).toISOString(), p_to: from.toISOString() }),
      ]);
      if (cur.error || prev.error) throw new Error((cur.error ?? prev.error)!.message);
      const current = cur.data as BusinessMetrics;
      const previous = prev.data as BusinessMetrics;
      const r = await runAi(caller, "insights", {
        system: insightsSystem(facts.name),
        content: `<business>\n${facts.text}\n</business>\n\nNow: ${nowIn(facts.timezone)}\n\n<numbers>\n${metricsText(current, previous, "last week (Monday to Monday)")}\n</numbers>`,
        schema: insightsSchema,
        idempotencyKey: `weekly_insights:${from.toISOString().slice(0, 10)}`,
      });
      const { error: saveErr } = await db.rpc("ai_save_report", {
        p_tenant: t.tenant_id, p_kind: "insights", p_from: from.toISOString(), p_to: to.toISOString(),
        p_title: `Week of ${from.toISOString().slice(0, 10)}`, p_body: r.data, p_metrics: { current, previous },
        p_usage: r.usageId, p_trigger: "weekly",
      });
      if (saveErr) throw new Error(saveErr.message);
      result.written += 1;
    } catch (e) {
      if (e instanceof AiRefusedError) {
        result.skipped += 1;
        console.info(`ai: weekly insights skipped for ${t.tenant_id} (${e.reason})`);
      } else {
        result.failed += 1;
        console.error(`ai: weekly insights failed for ${t.tenant_id}`, e instanceof Error ? e.message : e);
      }
    }
  }
  return result;
}
