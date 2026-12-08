import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { serverEnv } from "@/env";
import type { TenantContext } from "@/server/auth/tenant";
import {
  AiError, AiProviderError, MODELS, NO_USAGE, aiConfigured, billed, countInputTokens, generateJson, type ProviderUsage,
} from "@/server/integrations/anthropic";
import { AiRefusedError } from "./errors";
import { roughInputTokens, worthCounting } from "./estimate";
import { FEATURES, type FeatureKey } from "./features";
import { wallet } from "./wallet";

/**
 * The only way Nexora runs AI. Every request:
 *   1. holds the business's worst-case credits in the database (ai_reserve) — if it can't,
 *      the request stops here and Claude is never called;
 *   2. calls Claude with a hard timeout and the feature's output limit;
 *   3. settles the real token cost (ai_settle), never more than the hold, even when the
 *      call failed but Anthropic still billed it.
 * Features describe what they need; they never call the provider themselves
 * (tests/unit/ai-gateway.test.ts fails the build if anything else imports it).
 */

export type AiCaller =
  | { kind: "user"; ctx: TenantContext }
  | { kind: "system"; tenantId: string; trigger: { type: string; id: string } };

export type AiRequest<S extends z.ZodType> = {
  system: string;
  content: string | Anthropic.Beta.BetaContentBlockParam[];
  schema: S;
  effort?: "low" | "medium" | "high";
  /** Same key twice for one business = one request (stops double clicks). */
  idempotencyKey?: string;
};

export type AiResult<T> = { data: T; creditUnits: number; usageId: string };

export function aiDisabledByEnv() {
  return process.env.AI_DISABLED === "true";
}

/** Whether AI can run at all on this deployment (key present, not switched off by env). */
export function aiAvailable() {
  return aiConfigured() && !aiDisabledByEnv();
}

async function estimateInput(model: string, system: string, content: Anthropic.Beta.BetaContentBlockParam[]) {
  const rough = roughInputTokens(system, content);
  if (!worthCounting(system, content)) return rough;
  try {
    const counted = await countInputTokens({ model: model as never, system, content });
    return counted == null ? rough : Math.ceil(counted * 1.05) + 50;
  } catch {
    return rough;
  }
}

export async function runAi<S extends z.ZodType>(caller: AiCaller, feature: FeatureKey, req: AiRequest<S>): Promise<AiResult<z.output<S>>> {
  if (aiDisabledByEnv()) throw new AiError("AI is paused by Nexora right now. Please try again later.");
  if (!aiConfigured()) throw new AiError("AI isn't set up yet. It turns on once the AI key is added.");
  if (!serverEnv().SUPABASE_SERVICE_ROLE_KEY && process.env.NODE_ENV !== "test") {
    throw new AiError("AI isn't set up yet: the server key for recording AI usage is missing.");
  }
  const def = FEATURES[feature];
  const model = MODELS[def.tier];
  const content = typeof req.content === "string" ? [{ type: "text" as const, text: req.content }] : req.content;
  const inputTokens = await estimateInput(model, req.system, content);

  const w = wallet();
  const hold = await w.reserve(caller.kind, {
    tenantId: caller.kind === "user" ? caller.ctx.tenant.id : caller.tenantId,
    feature,
    model,
    inputTokens,
    maxOutputTokens: def.maxOutputTokens,
    idempotencyKey: req.idempotencyKey,
    triggerType: caller.kind === "system" ? caller.trigger.type : undefined,
    triggerId: caller.kind === "system" ? caller.trigger.id : undefined,
    promptVersion: def.promptVersion,
    timeoutSeconds: def.timeoutSeconds,
    impersonationId: caller.kind === "user" ? caller.ctx.impersonationId : null,
  });
  if (!hold.ok) throw new AiRefusedError(hold.reason, hold.neededUnits, hold.availableUnits);

  let usage: ProviderUsage = NO_USAGE(model);
  try {
    const r = await generateJson({
      model,
      system: req.system,
      content,
      schema: req.schema,
      maxTokens: def.maxOutputTokens,
      timeoutMs: def.timeoutSeconds * 1000,
      effort: req.effort,
      onStart: ({ providerRequestId, usage: u }) => w.markStarted(hold.usageId, providerRequestId, u),
    });
    usage = r.usage;
    const settled = await settle(hold.usageId, "succeeded", usage);
    return { data: r.data, creditUnits: settled?.creditUnits ?? 0, usageId: hold.usageId };
  } catch (e) {
    if (e instanceof AiProviderError) {
      usage = e.usage;
      await settle(hold.usageId, "failed", usage, e.code);
    } else {
      // Not a provider failure (it happened before or after the call): nothing was billed by
      // this point unless usage was recorded above.
      await settle(hold.usageId, "failed", usage, billed(usage) ? "post_processing" : "internal");
    }
    throw e;
  }
}

/**
 * Settles a request. If the database can't be reached the hold stays open and the next
 * reservation (or the nightly job) closes it by the stale-hold rule, so nothing is lost.
 */
async function settle(usageId: string, status: "succeeded" | "failed", usage: ProviderUsage, code?: string) {
  try {
    return await wallet().settle(usageId, status, usage, code);
  } catch (e) {
    console.error("[ai] settle failed", usageId, e);
    return null;
  }
}
