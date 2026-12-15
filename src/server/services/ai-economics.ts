import "server-only";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";

/**
 * Nexora's own AI economics, for the platform admin console only. The database function
 * refuses anyone who is not a platform admin (at two-step level once they have it set up).
 * Money is micro-dollars (provider cost) and units (1 credit = 1,000 units = $0.01).
 */

export const ECONOMICS_PERIODS = [7, 30, 90] as const;
export type EconomicsPeriod = (typeof ECONOMICS_PERIODS)[number];

export type AiEconomics = {
  totals: {
    requests: number; succeeded: number; failed: number; rejected: number;
    customer_cost: number; internal_cost: number; credit_units: number; uncovered_units: number;
    settled_at_cap: number; failure_cost: number;
  };
  granted_units: { allowance: number; lots: number; adjustments: number };
  daily: { day: string; requests: number; cost: number; credit_units: number }[];
  by_tenant: { tenant_id: string; name: string; slug: string; requests: number; cost: number; internal_cost: number; credit_units: number; plan: string | null; allowance_used_pct: number | null }[];
  by_feature: { feature: string; requests: number; cost: number; avg_cost: number; credit_units: number; avg_credit_units: number }[];
  top_requests: { id: string; created_at: string; tenant: string; feature: string; model: string; status: string; input: number; output: number; cache_read: number; cache_write: number; cost: number; credit_units: number }[];
  reasons: { reason: string; status: string; count: number; cost: number }[];
  near_limit: { tenant_id: string; name: string; plan: string | null; used_pct: number; days_left: number }[];
  reconciliation: { day: string; reported: number; recorded: number; difference: number }[];
};

/** Credit value in micro-dollars: 1 unit = 10 micro-dollars ($0.01 per 1,000 units). */
export const unitsToMicroUsd = (units: number) => units * 10;

export function parsePeriod(value: string | undefined): EconomicsPeriod {
  const n = Number(value);
  return (ECONOMICS_PERIODS as readonly number[]).includes(n) ? (n as EconomicsPeriod) : 30;
}

export async function getAiEconomics(days: EconomicsPeriod): Promise<AiEconomics> {
  // Read cookies (request data) before the clock, so Next renders this at request time.
  const supabase = await createUserClient();
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000);
  const { data, error } = await supabase.rpc("admin_ai_economics", { p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) throw new Error(friendlyDbError(error.message));
  return data as AiEconomics;
}
