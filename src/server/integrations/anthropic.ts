import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { serverEnv } from "@/env";
import { clampToSchema, toStrictSchema, zodToJsonSchema } from "@/lib/ai/json-schema";

/**
 * The one place Nexora talks to Claude. Only the AI gateway (src/server/ai/gateway.ts) may
 * call it: the gateway reserves the business's credits first and settles the real cost
 * afterwards (enforced by eslint and tests/unit/ai-gateway.test.ts).
 *
 * Prices live in the database (ai_model_prices), not here, so the cost of every request is
 * worked out in one place from the token counts this module reports.
 */

export const MODELS = {
  /** Whole-site generation: the best writing, used rarely. */
  best: "claude-opus-5-5",
  /** Short rewrites and SEO suggestions. */
  standard: "claude-sonnet-5-5",
  /** Photo descriptions and anything that needs to be fast and cheap. */
  fast: "claude-haiku-5-5",
} as const;
export type ModelTier = keyof typeof MODELS;
export type ModelId = (typeof MODELS)[ModelTier];

/** Token counts by type, as Anthropic bills them. */
export type ProviderUsage = {
  /** The model that actually answered. */
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
  webSearches: number;
};

export const NO_USAGE = (model: string): ProviderUsage => ({
  model, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, webSearches: 0,
});

export function billed(u: ProviderUsage) {
  return u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWrite5mTokens + u.cacheWrite1hTokens + u.webSearches > 0;
}

export class AiError extends Error {}

/** A provider failure. `usage` is what Anthropic billed for it (all zero if nothing). */
export class AiProviderError extends AiError {
  constructor(message: string, readonly code: string, readonly usage: ProviderUsage) {
    super(message);
  }
}

export function aiConfigured() {
  return Boolean(serverEnv().ANTHROPIC_API_KEY);
}

let client: Anthropic | null = null;
function getClient() {
  const key = serverEnv().ANTHROPIC_API_KEY;
  if (!key) throw new AiError("AI isn't set up yet. Add ANTHROPIC_API_KEY in Vercel to turn it on.");
  // No automatic retries: each attempt can be billed, and the gateway holds credits for one.
  client ??= new Anthropic({ apiKey: key, maxRetries: 0 });
  return client;
}

export type JsonRequest = {
  model: ModelId;
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  jsonSchema: Record<string, unknown>;
  maxTokens: number;
  effort?: "low" | "medium" | "high";
  timeoutMs: number;
  /** Called once the provider starts answering, with its message id and input tokens. */
  onStart?: (info: { providerRequestId: string; usage: ProviderUsage }) => void | Promise<void>;
};
export type JsonResponse = { json: unknown; usage: ProviderUsage };

/** Lets tests replace Claude with a stand-in. */
type Caller = (req: JsonRequest) => Promise<JsonResponse>;
let override: Caller | null = null;
export function setAiCallerForTests(fn: Caller | null) {
  override = fn;
}

type RawUsage = Partial<Anthropic.Beta.BetaUsage> | undefined | null;
function usageFrom(model: string, u: RawUsage): ProviderUsage {
  const created = u?.cache_creation_input_tokens ?? 0;
  const by1h = u?.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const by5m = u?.cache_creation ? u.cache_creation.ephemeral_5m_input_tokens : created;
  return {
    model,
    inputTokens: u?.input_tokens ?? 0,
    outputTokens: u?.output_tokens ?? 0,
    cacheReadTokens: u?.cache_read_input_tokens ?? 0,
    cacheWrite5mTokens: by5m ?? 0,
    cacheWrite1hTokens: by1h,
    webSearches: u?.server_tool_use?.web_search_requests ?? 0,
  };
}

async function callClaude(req: JsonRequest): Promise<JsonResponse> {
  if (override) return override(req);
  const anthropic = getClient();
  // No server-side fallback: every request is answered (and priced) by the model asked for.
  const stream = anthropic.beta.messages.stream(
    {
      model: req.model,
      max_tokens: req.maxTokens,
      system: req.system,
      messages: [{ role: "user", content: req.content }],
      output_config: { format: { type: "json_schema", schema: req.jsonSchema }, ...(req.effort ? { effort: req.effort } : {}) },
    },
    { timeout: req.timeoutMs, signal: AbortSignal.timeout(req.timeoutMs) },
  );
  let started: Promise<void> | undefined;
  stream.on("streamEvent", (event) => {
    if (event.type === "message_start" && req.onStart && !started) {
      started = Promise.resolve(req.onStart({ providerRequestId: event.message.id, usage: usageFrom(event.message.model, event.message.usage) })).catch(() => {});
    }
  });
  const soFar = () => usageFrom(stream.currentMessage?.model ?? req.model, stream.currentMessage?.usage);

  let message;
  try {
    message = await stream.finalMessage();
  } catch (e) {
    await started;
    const usage = soFar();
    if (e instanceof Anthropic.RateLimitError) throw new AiProviderError("The AI is busy right now. Please try again in a minute.", "rate_limited", usage);
    if (e instanceof Anthropic.AuthenticationError) throw new AiProviderError("The AI key isn't valid. Check ANTHROPIC_API_KEY in Vercel.", "auth", usage);
    if (e instanceof Anthropic.APIConnectionTimeoutError || stream.aborted || (e instanceof Error && e.name === "TimeoutError")) {
      throw new AiProviderError("The AI took too long to answer. Please try again.", "timeout", usage);
    }
    if (e instanceof Anthropic.APIError) throw new AiProviderError("The AI couldn't answer just now. Please try again.", "provider_error", usage);
    throw new AiProviderError("The AI couldn't answer just now. Please try again.", "unknown", usage);
  }
  await started;
  const usage = usageFrom(message.model, message.usage);
  if (message.stop_reason === "refusal") throw new AiProviderError("The AI declined this request. Try different wording.", "refusal", usage);
  if (message.stop_reason === "max_tokens") throw new AiProviderError("The answer was too long. Try asking for less at once.", "max_tokens", usage);
  const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  try {
    return { json: JSON.parse(text), usage };
  } catch {
    throw new AiProviderError("The AI's answer was incomplete. Please try again.", "invalid_json", usage);
  }
}

/**
 * Asks Claude for JSON matching `schema`. Too-long text is trimmed to the schema's limits,
 * then the result is validated with Zod; anything still invalid is an error (which still
 * carries the billed usage, so the gateway can settle it).
 */
export async function generateJson<S extends z.ZodType>(opts: {
  model: ModelId;
  system: string;
  content: string | Anthropic.Beta.BetaContentBlockParam[];
  schema: S;
  maxTokens: number;
  timeoutMs: number;
  effort?: "low" | "medium" | "high";
  onStart?: JsonRequest["onStart"];
}): Promise<{ data: z.output<S>; usage: ProviderUsage }> {
  const original = zodToJsonSchema(opts.schema);
  const content = typeof opts.content === "string" ? [{ type: "text" as const, text: opts.content }] : opts.content;
  const r = await callClaude({
    model: opts.model, system: opts.system, content, jsonSchema: toStrictSchema(original),
    maxTokens: opts.maxTokens, effort: opts.effort, timeoutMs: opts.timeoutMs, onStart: opts.onStart,
  });
  const parsed = opts.schema.safeParse(clampToSchema(r.json, original));
  if (!parsed.success) throw new AiProviderError("The AI's answer didn't fit the page layout. Please try again.", "invalid_output", r.usage);
  return { data: parsed.data, usage: r.usage };
}

/** Counts a prompt's input tokens with Anthropic's free counting endpoint. */
export async function countInputTokens(req: { model: ModelId; system: string; content: Anthropic.Beta.BetaContentBlockParam[] }) {
  if (override) return null;
  const r = await getClient().beta.messages.countTokens({ model: req.model, system: req.system, messages: [{ role: "user", content: req.content }] });
  return r.input_tokens;
}
