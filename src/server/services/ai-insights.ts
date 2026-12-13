import "server-only";
import { roleAtLeast } from "@/server/auth/roles";
import type { TenantContext } from "@/server/auth/tenant";
import { createUserClient } from "@/server/db/server";
import { businessFacts, nowIn } from "@/server/ai/context/business";
import { dayAgenda } from "@/server/ai/context/records";
import { runAi } from "@/server/ai/gateway";
import type { Briefing } from "@/server/ai/prompts/briefing";
import {
  OPS_ACTIONS, insightsSchema, insightsSystem, opsPlanSchema, opsPlanSystem, reportSchema, reportSystem,
  type Insights, type Report,
} from "@/server/ai/prompts/insights";
import { metricsText, todayRange, type BusinessMetrics, type InsightPeriod } from "@/lib/business-metrics";
import { HREF, proposeAll } from "@/server/services/ai-assistant";

/**
 * Business insights, written reports and "plan my day". The numbers come from
 * public.business_metrics() (owners and admins only) and cost no credits; only the AI
 * write-ups do. Reports are saved after the AI request succeeds and is paid for.
 */

const DAY = 86_400_000;
const user = (ctx: TenantContext) => ({ kind: "user" as const, ctx });

export type ReportRow = {
  id: string;
  kind: "insights" | "report";
  title: string;
  period_from: string;
  period_to: string;
  trigger: "user" | "weekly";
  created_at: string;
};
export type SavedReport = ReportRow & { body: Insights | Report; metrics: { current: BusinessMetrics; previous: BusinessMetrics | null } };

function friendly(message: string) {
  if (message.includes("not authorized")) return "Only owners and admins can see business numbers.";
  return message;
}

export async function getMetrics(tenantId: string, from: Date, to: Date): Promise<BusinessMetrics> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("business_metrics", { p_tenant: tenantId, p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) throw new Error(friendly(error.message));
  return data as BusinessMetrics;
}

/** This period and the one before it, ending now. */
export async function getMetricsPair(tenantId: string, days: InsightPeriod) {
  const to = new Date();
  const from = new Date(to.getTime() - days * DAY);
  const before = new Date(from.getTime() - days * DAY);
  const [current, previous] = await Promise.all([getMetrics(tenantId, from, to), getMetrics(tenantId, before, from)]);
  return { current, previous, from, to };
}

const periodLabel = (days: number) => `the last ${days} days`;

async function save(ctx: TenantContext, kind: "insights" | "report", pair: Awaited<ReturnType<typeof getMetricsPair>>, title: string, body: unknown, usageId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("ai_save_report", {
    p_tenant: ctx.tenant.id, p_kind: kind, p_from: pair.from.toISOString(), p_to: pair.to.toISOString(),
    p_title: title, p_body: body, p_metrics: { current: pair.current, previous: pair.previous }, p_usage: usageId,
  });
  if (error) throw new Error(friendly(error.message));
  return data as string;
}

export async function generateInsights(ctx: TenantContext, days: InsightPeriod, clickId: string) {
  const supabase = await createUserClient();
  const [facts, pair] = await Promise.all([businessFacts(supabase, ctx.tenant.id), getMetricsPair(ctx.tenant.id, days)]);
  const r = await runAi(user(ctx), "insights", {
    system: insightsSystem(facts.name),
    content: `<business>\n${facts.text}\n</business>\n\nNow: ${nowIn(ctx.tenant.timezone)}\n\n<numbers>\n${metricsText(pair.current, pair.previous, periodLabel(days))}\n</numbers>`,
    schema: insightsSchema,
    idempotencyKey: `insights:${clickId}`,
  });
  const title = `Insights for ${periodLabel(days)}`;
  return { id: await save(ctx, "insights", pair, title, r.data, r.usageId), credits: r.creditUnits };
}

export async function generateReport(ctx: TenantContext, days: InsightPeriod, clickId: string) {
  const supabase = await createUserClient();
  const [facts, pair] = await Promise.all([businessFacts(supabase, ctx.tenant.id), getMetricsPair(ctx.tenant.id, days)]);
  const r = await runAi(user(ctx), "report", {
    system: reportSystem(facts.name),
    content: `<business>\n${facts.text}\n</business>\n\nNow: ${nowIn(ctx.tenant.timezone)}\n\n<numbers>\n${metricsText(pair.current, pair.previous, periodLabel(days))}\n</numbers>`,
    schema: reportSchema,
    idempotencyKey: `report:${clickId}`,
  });
  return { id: await save(ctx, "report", pair, r.data.title || `Report for ${periodLabel(days)}`, r.data, r.usageId), credits: r.creditUnits };
}

export async function listReports(tenantId: string, limit = 20): Promise<ReportRow[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("ai_reports").select("id, kind, title, period_from, period_to, trigger, created_at")
    .eq("tenant_id", tenantId).in("kind", ["insights", "report"]).order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as ReportRow[];
}

export async function getReport(tenantId: string, id: string): Promise<SavedReport | null> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("ai_reports").select("id, kind, title, period_from, period_to, trigger, created_at, body, metrics")
    .eq("tenant_id", tenantId).eq("id", id).in("kind", ["insights", "report"]).maybeSingle();
  if (error) throw new Error(error.message);
  return data as SavedReport | null;
}

/** Today's morning briefing, if one was written (admins; RLS). `since` is local midnight. */
export async function todaysBriefing(tenantId: string, since: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("ai_reports").select("id, title, period_from, body, created_at")
    .eq("tenant_id", tenantId).eq("kind", "briefing").gte("period_from", since).order("period_from", { ascending: false }).limit(1).maybeSingle();
  return data as { id: string; title: string; period_from: string; body: Briefing; created_at: string } | null;
}

/** The newest insight cards, for the AI home page. */
export async function latestInsights(tenantId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("ai_reports").select("id, kind, title, period_from, period_to, trigger, created_at, body, metrics")
    .eq("tenant_id", tenantId).eq("kind", "insights").order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data as SavedReport | null;
}

export async function deleteReport(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("ai_reports").delete().eq("tenant_id", tenantId).eq("id", id);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------- plan my day

export type DayPlan = {
  summary: string;
  steps: { time: string; text: string; href: string | null }[];
  warnings: string[];
  proposed: number;
  credits: number;
};

export async function planMyDay(ctx: TenantContext, clickId: string): Promise<DayPlan> {
  const supabase = await createUserClient();
  const range = todayRange(ctx.tenant.timezone);
  const [facts, agenda] = await Promise.all([
    businessFacts(supabase, ctx.tenant.id),
    dayAgenda(supabase, ctx.tenant.id, ctx.tenant.timezone, range, ctx.profile.id),
  ]);
  const r = await runAi(user(ctx), "ops_plan", {
    system: opsPlanSystem(facts.name),
    content: `<business>\n${facts.text}\n</business>\n\nNow: ${nowIn(ctx.tenant.timezone)}\n\n<context>\n${agenda.text}\n</context>`,
    schema: opsPlanSchema,
    idempotencyKey: `ops_plan:${clickId}`,
  });
  const proposed = roleAtLeast(ctx.role, "staff")
    ? await proposeAll(ctx, r.data.actions, { known: agenda.known, allowed: OPS_ACTIONS, usageId: r.usageId })
    : [];
  return {
    summary: r.data.summary,
    steps: r.data.steps.map((s) => {
      const k = s.recordId ? agenda.known.get(s.recordId) : undefined;
      return { time: s.time, text: s.text, href: k && s.recordId ? HREF[k.kind](ctx.tenant.slug, s.recordId) : null };
    }),
    warnings: r.data.warnings,
    proposed: proposed.filter((p) => p.id).length,
    credits: r.creditUnits,
  };
}
