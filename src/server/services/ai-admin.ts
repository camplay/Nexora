import "server-only";
import { randomUUID } from "node:crypto";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";
import { formatCredits } from "@/server/ai/credits";

/**
 * AI credits from the platform admin console. Every call runs as the signed-in admin; the
 * database functions check they really are a platform admin (with two-step sign-in).
 */

export type PlanRow = { key: string; name: string; ai_monthly_units: number };
export type TenantAiAdmin = {
  wallet: { plan_key: string | null; allowance_units: number; period_granted_units: number; period_start: string | null; period_end: string | null; period_source: string | null; held_units: number } | null;
  settings: { enabled: boolean; platform_disabled: boolean; platform_disabled_reason: string | null } | null;
  lotUnits: number;
  plans: PlanRow[];
  recent: { id: string; feature: string; model: string; status: string; funding: string; credit_units: number; reject_reason: string | null; error_code: string | null; created_at: string; cost_micro_usd: number | null }[];
  periodCostMicroUsd: number;
  periodCreditUnits: number;
};

function check(error: { message: string } | null) {
  if (!error) return;
  const removable = /only (\d+) units can be removed/.exec(error.message);
  if (removable) throw new Error(`Only ${formatCredits(Number(removable[1]))} unspent credits can be removed right now.`);
  throw new Error(friendlyDbError(error.message));
}

export async function getTenantAiAdmin(tenantId: string): Promise<TenantAiAdmin> {
  const supabase = await createUserClient();
  const [wallet, settings, lots, plans, usage] = await Promise.all([
    supabase.from("ai_wallets").select("plan_key, allowance_units, period_granted_units, period_start, period_end, period_source, held_units").eq("tenant_id", tenantId).maybeSingle(),
    supabase.from("ai_settings").select("enabled, platform_disabled, platform_disabled_reason").eq("tenant_id", tenantId).maybeSingle(),
    supabase.from("ai_credit_lots").select("units_left").eq("tenant_id", tenantId).gt("units_left", 0).gt("expires_at", new Date().toISOString()),
    supabase.from("plans").select("key, name, ai_monthly_units").eq("active", true).order("position"),
    supabase.from("ai_usage")
      .select("id, feature, model, status, funding, credit_units, reject_reason, error_code, created_at, ai_provider_costs(cost_micro_usd)")
      .eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(15),
  ]);
  check(wallet.error); check(settings.error); check(lots.error); check(plans.error); check(usage.error);

  const periodStart = wallet.data?.period_start;
  let periodCostMicroUsd = 0;
  let periodCreditUnits = 0;
  if (periodStart) {
    const [costs, credits] = await Promise.all([
      supabase.from("ai_provider_costs").select("cost_micro_usd").eq("tenant_id", tenantId).gte("created_at", periodStart),
      supabase.from("ai_usage").select("credit_units").eq("tenant_id", tenantId).eq("funding", "customer").gte("created_at", periodStart),
    ]);
    check(costs.error); check(credits.error);
    periodCostMicroUsd = (costs.data ?? []).reduce((n, r) => n + Number(r.cost_micro_usd), 0);
    periodCreditUnits = (credits.data ?? []).reduce((n, r) => n + Number(r.credit_units), 0);
  }

  return {
    wallet: wallet.data as TenantAiAdmin["wallet"],
    settings: settings.data as TenantAiAdmin["settings"],
    lotUnits: (lots.data ?? []).reduce((n, r) => n + Number(r.units_left), 0),
    plans: (plans.data ?? []) as PlanRow[],
    recent: (usage.data ?? []).map((r) => {
      const cost = r.ai_provider_costs as unknown as { cost_micro_usd: number } | { cost_micro_usd: number }[] | null;
      const one = Array.isArray(cost) ? cost[0] : cost;
      return { ...(r as Omit<TenantAiAdmin["recent"][number], "cost_micro_usd">), cost_micro_usd: one ? Number(one.cost_micro_usd) : null };
    }),
    periodCostMicroUsd,
    periodCreditUnits,
  };
}

/** Starts a one-month allowance period on a plan, by hand (until Stripe billing exists). */
export async function startManualPeriod(tenantId: string, plan: string) {
  const supabase = await createUserClient();
  const start = new Date();
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const { error } = await supabase.rpc("ai_start_period", {
    p_tenant: tenantId, p_plan: plan, p_start: start.toISOString(), p_end: end.toISOString(), p_source: "manual", p_ref: `manual:${randomUUID()}`,
  });
  check(error);
}

export async function adjustCredits(tenantId: string, units: number, reason: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("ai_admin_adjust", { p_tenant: tenantId, p_units: units, p_reason: reason });
  check(error);
}

/** Nexora's AI switch for one business, or for every business when tenantId is null. */
export async function setPlatformAiDisabled(tenantId: string | null, disabled: boolean, reason?: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("admin_set_ai_disabled", { p_tenant: tenantId, p_disabled: disabled, p_reason: reason ?? null });
  check(error);
}

export async function getPlatformAiEnabled() {
  const supabase = await createUserClient();
  const { data } = await supabase.from("platform_flags").select("value").eq("key", "ai_enabled").maybeSingle();
  return data ? data.value !== false : true;
}

/** The business's own AI switch (owners turn it on; owners and admins turn it off). */
export async function setTenantAiEnabled(tenantId: string, enabled: boolean) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("ai_set_enabled", { p_tenant: tenantId, p_enabled: enabled });
  check(error);
}
