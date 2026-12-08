import "server-only";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";
import type { AutomationInput, Trigger } from "@/lib/automations";

/**
 * Automations for the dashboard. Every query runs as the signed-in user, so RLS limits it to
 * the caller's business (owners and admins change them; everyone can see them). Every lookup
 * by id is also filtered by the tenant id resolved from the URL.
 */

export type AutomationRow = {
  id: string;
  name: string;
  trigger: Trigger;
  filter: AutomationInput["filter"];
  steps: AutomationInput["steps"];
  enabled: boolean;
  created_at: string;
  updated_at: string;
};
export type RunRow = {
  id: string;
  automation_id: string;
  contact_id: string;
  lead_id: string | null;
  appointment_id: string | null;
  step: number;
  run_at: string;
  status: "waiting" | "running" | "done" | "stopped" | "failed";
  log: { at: string; step: number; type?: string; result?: string }[];
  last_error: string | null;
  created_at: string;
  finished_at: string | null;
  contacts: { name: string } | null;
};

const COLUMNS = "id, name, trigger, filter, steps, enabled, created_at, updated_at";

function fail(error: { message: string } | null) {
  if (!error) return;
  if (error.message.includes("unknown stage")) throw new Error("That stage wasn't found. Pick another one.");
  if (error.message.includes("unknown service")) throw new Error("That service wasn't found. Pick another one.");
  throw new Error(friendlyDbError(error.message));
}

export async function listAutomations(tenantId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("automations").select(COLUMNS).eq("tenant_id", tenantId).order("created_at");
  fail(error);
  return (data ?? []) as AutomationRow[];
}

export async function getAutomation(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("automations").select(COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  fail(error);
  return data as AutomationRow | null;
}

export async function createAutomation(tenantId: string, input: AutomationInput, enabled = false) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("automations")
    .insert({ tenant_id: tenantId, name: input.name, trigger: input.trigger, filter: input.filter, steps: input.steps, enabled })
    .select("id")
    .single();
  fail(error);
  return (data as { id: string }).id;
}

export async function updateAutomation(tenantId: string, id: string, input: AutomationInput) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("automations")
    .update({ name: input.name, trigger: input.trigger, filter: input.filter, steps: input.steps })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select("id");
  fail(error);
  if (!data?.length) throw new Error("That automation wasn't found.");
}

export async function setEnabled(tenantId: string, id: string, enabled: boolean) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("automations").update({ enabled }).eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That automation wasn't found.");
}

export async function deleteAutomation(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("automations").delete().eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That automation wasn't found.");
}

/** Recent runs of one automation, or of all of them. */
export async function listRuns(tenantId: string, automationId?: string, limit = 30) {
  const supabase = await createUserClient();
  let q = supabase
    .from("automation_runs")
    .select("id, automation_id, contact_id, lead_id, appointment_id, step, run_at, status, log, last_error, created_at, finished_at, contacts(name)")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (automationId) q = q.eq("automation_id", automationId);
  const { data, error } = await q;
  fail(error);
  return (data ?? []) as unknown as RunRow[];
}

/** Counts per automation: runs waiting now, and runs in the last 30 days. */
export async function runCounts(tenantId: string) {
  const supabase = await createUserClient();
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("automation_runs")
    .select("automation_id, status")
    .eq("tenant_id", tenantId)
    .gte("created_at", since)
    .limit(5000);
  fail(error);
  const out: Record<string, { waiting: number; total: number }> = {};
  for (const r of (data ?? []) as { automation_id: string; status: string }[]) {
    const c = (out[r.automation_id] ??= { waiting: 0, total: 0 });
    c.total += 1;
    if (r.status === "waiting" || r.status === "running") c.waiting += 1;
  }
  return out;
}

export async function stopRun(tenantId: string, runId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("automation_runs")
    .update({ status: "stopped" })
    .eq("tenant_id", tenantId)
    .eq("id", runId)
    .eq("status", "waiting")
    .select("id");
  fail(error);
  if (!data?.length) throw new Error("That run already finished or is running right now.");
}

/** Stages and services the builder can pick from. */
export async function builderOptions(tenantId: string) {
  const supabase = await createUserClient();
  const [stages, services, profile] = await Promise.all([
    supabase.from("pipeline_stages").select("id, name, pipeline_id, position, pipelines(name, is_default)").eq("tenant_id", tenantId).order("position"),
    supabase.from("services").select("id, name").eq("tenant_id", tenantId).order("position").order("name"),
    supabase.from("business_profiles").select("review_url").eq("tenant_id", tenantId).maybeSingle(),
  ]);
  fail(stages.error);
  fail(services.error);
  type StageOpt = { id: string; name: string; pipeline_id: string; pipelines: { name: string; is_default: boolean } | null };
  const st = (stages.data ?? []) as unknown as StageOpt[];
  const multi = new Set(st.map((s) => s.pipeline_id)).size > 1;
  return {
    stages: st.map((s) => ({ id: s.id, name: multi && s.pipelines ? `${s.pipelines.name}: ${s.name}` : s.name })),
    services: (services.data ?? []) as { id: string; name: string }[],
    hasReviewUrl: Boolean((profile.data as { review_url: string | null } | null)?.review_url),
  };
}
