import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";
import { businessFacts, nowIn } from "@/server/ai/context/business";
import { AiRefusedError } from "@/server/ai/errors";
import { aiAvailable, runAi, type AiCaller } from "@/server/ai/gateway";
import { briefingSchema, briefingSystem, cleanBriefing } from "@/server/ai/prompts/briefing";
import { zonedToIso } from "@/server/ai/prompts/proposals";
import { gatherSignals, localDay } from "@/server/services/signals";
import { pickSignals } from "@/lib/signals";
import { briefingAgendaText, nextDay, type AgendaRow } from "@/lib/briefing";

/**
 * Morning briefings for businesses that switched them on (AI settings, Automatic AI). Runs
 * from the nightly AI job (09:30 UTC, early morning in US time zones). One per business per
 * local day: a business that already has today's is skipped. Like every AI request it
 * reserves the business's own credits first (about 1); with too few it is simply skipped.
 */

export async function runMorningBriefings(opts: { budgetMs: number; now?: Date }) {
  const started = Date.now();
  const now = opts.now ?? new Date();
  const result = { due: 0, written: 0, skipped: 0, failed: 0, deferred: 0 };
  if (!aiAvailable()) return result;
  const db = createServiceRoleClient();
  const { data: tenants, error } = await db.rpc("ai_briefing_tenants");
  if (error) throw new Error(`ai_briefing_tenants failed: ${error.message}`);
  const list = (tenants ?? []) as { tenant_id: string; timezone: string }[];

  for (const t of list) {
    const day = localDay(t.timezone, now);
    const from = zonedToIso(`${day}T00:00`, t.timezone);
    const to = zonedToIso(`${nextDay(day)}T00:00`, t.timezone);
    if (!from || !to) continue;
    const { count } = await db.from("ai_reports").select("id", { count: "exact", head: true })
      .eq("tenant_id", t.tenant_id).eq("kind", "briefing").eq("period_from", from);
    if (count) continue;
    result.due += 1;
    if (Date.now() - started > opts.budgetMs) { result.deferred += 1; continue; }
    const caller: AiCaller = { kind: "system", tenantId: t.tenant_id, trigger: { type: "morning_briefing", id: day } };
    try {
      const [facts, appts, signals] = await Promise.all([
        businessFacts(db, t.tenant_id),
        db.from("appointments").select("starts_at, ends_at, service_name, status, contact:contacts(name)")
          .eq("tenant_id", t.tenant_id).eq("status", "scheduled").gte("starts_at", from).lt("starts_at", to)
          .order("starts_at").limit(40),
        gatherSignals(db, t.tenant_id, { staff: true, admin: true, timeZone: t.timezone, now: now.getTime() }),
      ]);
      if (appts.error) throw new Error(appts.error.message);
      const agenda: AgendaRow[] = (appts.data ?? []).map((a) => ({
        starts_at: a.starts_at as string, ends_at: a.ends_at as string, service: String(a.service_name),
        name: (a.contact as unknown as { name: string } | null)?.name ?? null,
      }));
      const top = pickSignals(signals, new Set()).shown;
      const links = new Set(["/appointments", ...top.map((s) => s.path)]);
      const content = [
        `<business>\n${facts.text}\n</business>`,
        `Now: ${nowIn(t.timezone, now)}`,
        `<agenda>\n${briefingAgendaText(agenda, t.timezone)}\n</agenda>`,
        `<signals>\n${top.length ? top.map((s) => `- ${s.title}: ${s.detail} (path ${s.path})`).join("\n") : "Nothing slipping."}\n</signals>`,
        `<links>\n${[...links].join("\n")}\n</links>`,
      ].join("\n\n");
      const r = await runAi(caller, "briefing", {
        system: briefingSystem(facts.name),
        content,
        schema: briefingSchema,
        idempotencyKey: `morning_briefing:${day}`,
      });
      const body = cleanBriefing(r.data, links);
      const { error: saveErr } = await db.rpc("ai_save_report", {
        p_tenant: t.tenant_id, p_kind: "briefing", p_from: from, p_to: to,
        p_title: `Briefing for ${day}`, p_body: body,
        p_metrics: { appointments: agenda.length, signals: top.map((s) => s.kind) },
        p_usage: r.usageId, p_trigger: "daily",
      });
      if (saveErr) throw new Error(saveErr.message);
      result.written += 1;
    } catch (e) {
      if (e instanceof AiRefusedError) {
        result.skipped += 1;
        console.info(`ai: morning briefing skipped for ${t.tenant_id} (${e.reason})`);
      } else {
        result.failed += 1;
        console.error(`ai: morning briefing failed for ${t.tenant_id}`, e instanceof Error ? e.message : e);
      }
    }
  }
  return result;
}
