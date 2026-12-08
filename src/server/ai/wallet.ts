import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/server/db/admin";
import { createUserClient } from "@/server/db/server";
import type { ProviderUsage } from "@/server/integrations/anthropic";
import type { AiBalance } from "./credits";

/**
 * Talks to the credit functions in the database (migration 20261209010000_ai_core.sql).
 *
 * ai_reserve runs as the signed-in member, so the database itself checks their membership
 * and role. Starting and settling a request use the service role: only the server may
 * report token counts, or a member could settle their own requests for free.
 */

export type ReserveRequest = {
  tenantId: string;
  feature: string;
  model: string;
  inputTokens: number;
  maxOutputTokens: number;
  maxSearches?: number;
  idempotencyKey?: string;
  triggerType?: string;
  triggerId?: string;
  promptVersion: string;
  timeoutSeconds: number;
  impersonationId?: string | null;
};
export type ReserveResult =
  | { ok: true; usageId: string; reservedUnits: number; funding: "customer" | "internal"; availableUnits: number }
  | { ok: false; reason: string; usageId?: string; neededUnits?: number; availableUnits?: number };

export type WalletPort = {
  reserve(as: "user" | "system", req: ReserveRequest): Promise<ReserveResult>;
  markStarted(usageId: string, providerRequestId: string, usage: ProviderUsage): Promise<void>;
  settle(usageId: string, status: "succeeded" | "failed", usage: ProviderUsage, errorCode?: string): Promise<{ creditUnits: number }>;
};

function service(): SupabaseClient {
  return createServiceRoleClient();
}

async function rpc<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} failed: ${error.message}`);
  return data as T;
}

const database: WalletPort = {
  async reserve(as, r) {
    const client = as === "user" ? await createUserClient() : service();
    const data = await rpc<Record<string, unknown>>(client, "ai_reserve", {
      p_tenant: r.tenantId,
      p_feature: r.feature,
      p_model: r.model,
      p_input_tokens: r.inputTokens,
      p_max_output_tokens: r.maxOutputTokens,
      p_max_searches: r.maxSearches ?? 0,
      p_idempotency_key: r.idempotencyKey ?? null,
      p_trigger_type: r.triggerType ?? null,
      p_trigger_id: r.triggerId ?? null,
      p_prompt_version: r.promptVersion,
      p_timeout_seconds: r.timeoutSeconds,
      p_impersonation: r.impersonationId ?? null,
    });
    if (data.ok === true) {
      return {
        ok: true,
        usageId: String(data.usage_id),
        reservedUnits: Number(data.reserved_units ?? 0),
        funding: data.funding === "internal" ? "internal" : "customer",
        availableUnits: Number(data.available_units ?? 0),
      };
    }
    return {
      ok: false,
      reason: String(data.reason ?? "unknown"),
      usageId: data.usage_id ? String(data.usage_id) : undefined,
      neededUnits: data.needed_units == null ? undefined : Number(data.needed_units),
      availableUnits: data.available_units == null ? undefined : Number(data.available_units),
    };
  },
  async markStarted(usageId, providerRequestId, u) {
    await rpc(service(), "ai_mark_started", {
      p_usage: usageId, p_provider_request_id: providerRequestId, p_input_tokens: u.inputTokens,
      p_cache_read: u.cacheReadTokens, p_cache_5m: u.cacheWrite5mTokens, p_cache_1h: u.cacheWrite1hTokens,
    });
  },
  async settle(usageId, status, u, errorCode) {
    const data = await rpc<Record<string, unknown>>(service(), "ai_settle", {
      p_usage: usageId, p_status: status, p_model: u.model, p_input: u.inputTokens, p_output: u.outputTokens,
      p_cache_read: u.cacheReadTokens, p_cache_5m: u.cacheWrite5mTokens, p_cache_1h: u.cacheWrite1hTokens,
      p_searches: u.webSearches, p_error: errorCode ?? null,
    });
    return { creditUnits: Number(data.credit_units ?? 0) };
  },
};

let override: WalletPort | null = null;
/** Lets tests replace the database with a stand-in. */
export function setWalletForTests(w: WalletPort | null) {
  override = w;
}
export function wallet(): WalletPort {
  return override ?? database;
}

/** The business's AI balance, as the signed-in member may see it. */
export async function getAiBalance(tenantId: string): Promise<AiBalance | null> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("ai_wallet_summary", { p_tenant: tenantId });
  if (error || !data) return null;
  const d = data as Record<string, unknown>;
  const num = (v: unknown) => (v == null ? null : Number(v));
  return {
    enabled: Boolean(d.enabled),
    switchedOffByBusiness: Boolean(d.switched_off_by_business),
    availableUnits: Number(d.available_units ?? 0),
    allowanceUnits: num(d.allowance_units),
    periodGrantedUnits: num(d.period_granted_units),
    lotUnits: num(d.lot_units),
    heldUnits: num(d.held_units),
    plan: (d.plan as string | null) ?? null,
    periodEnd: (d.period_end as string | null) ?? null,
    nextLotExpiry: (d.next_lot_expiry as string | null) ?? null,
  };
}
