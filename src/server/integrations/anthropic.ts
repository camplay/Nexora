import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { serverEnv } from "@/env";
import { clampToSchema, toStrictSchema, zodToJsonSchema } from "@/lib/ai/json-schema";

/**
 * The one place Nexora talks to Claude. Callers ask for JSON matching a Zod schema and get
 * back the parsed value plus token usage, which the AI service records per business.
 */

export const MODELS = {
  /** Whole-site generation: the best writing, used rarely. */
  site: "claude-opus-5-5",
  /** Short rewrites and SEO suggestions. */
  edit: "claude-sonnet-5-5",
  /** Photo descriptions and anything that needs to be fast and cheap. */
  fast: "claude-haiku-5-5",
} as const;
export type ModelId = (typeof MODELS)[keyof typeof MODELS];

/** List prices in US dollars per million tokens (input, output), checked 2026-12-08. */
const PRICES: Record<ModelId, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

export type AiUsage = { model: ModelId; inputTokens: number; outputTokens: number; costMicroUsd: number };

/** Cost in millionths of a dollar: tokens × dollars per million tokens. */
export function costMicroUsd(model: ModelId, inputTokens: number, outputTokens: number) {
  const [i, o] = PRICES[model];
  return Math.ceil(inputTokens * i + outputTokens * o);
}

export class AiError extends Error {}

export function aiConfigured() {
  return Boolean(serverEnv().ANTHROPIC_API_KEY);
}

let client: Anthropic | null = null;
function getClient() {
  const key = serverEnv().ANTHROPIC_API_KEY;
  if (!key) throw new AiError("AI isn't set up yet. Add ANTHROPIC_API_KEY in Vercel to turn it on.");
  client ??= new Anthropic({ apiKey: key, maxRetries: 2 });
  return client;
}

/** Lets tests replace Claude with a stand-in. */
type Caller = (req: JsonRequest) => Promise<{ json: unknown; inputTokens: number; outputTokens: number }>;
let override: Caller | null = null;
export function setAiCallerForTests(fn: Caller | null) {
  override = fn;
}

export type JsonRequest = {
  model: ModelId;
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  jsonSchema: Record<string, unknown>;
  maxTokens: number;
  effort?: "low" | "medium" | "high";
};

async function callClaude(req: JsonRequest) {
  if (override) return override(req);
  const anthropic = getClient();
  // Opus and Sonnet can hand a declined request to a fallback model on the server; Haiku can't.
  const fallback = req.model === MODELS.fast ? {} : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };
  const stream = anthropic.beta.messages.stream({
    model: req.model,
    max_tokens: req.maxTokens,
    system: req.system,
    messages: [{ role: "user", content: req.content }],
    output_config: { format: { type: "json_schema", schema: req.jsonSchema }, ...(req.effort ? { effort: req.effort } : {}) },
    ...fallback,
  });
  let message;
  try {
    message = await stream.finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new AiError("The AI is busy right now. Please try again in a minute.");
    if (e instanceof Anthropic.AuthenticationError) throw new AiError("The AI key isn't valid. Check ANTHROPIC_API_KEY in Vercel.");
    if (e instanceof Anthropic.APIError) throw new AiError("The AI couldn't answer just now. Please try again.");
    throw e;
  }
  if (message.stop_reason === "refusal") throw new AiError("The AI declined this request. Try different wording.");
  if (message.stop_reason === "max_tokens") throw new AiError("The answer was too long. Try asking for less at once.");
  const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new AiError("The AI's answer was incomplete. Please try again.");
  }
  return { json, inputTokens: message.usage.input_tokens + (message.usage.cache_read_input_tokens ?? 0) + (message.usage.cache_creation_input_tokens ?? 0), outputTokens: message.usage.output_tokens };
}

/**
 * Asks Claude for JSON matching `schema`. Too-long text is trimmed to the schema's limits,
 * then the result is validated with Zod; anything still invalid is an error.
 */
export async function generateJson<S extends z.ZodType>(opts: {
  model: ModelId;
  system: string;
  content: string | Anthropic.Beta.BetaContentBlockParam[];
  schema: S;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
}): Promise<{ data: z.output<S>; usage: AiUsage }> {
  const original = zodToJsonSchema(opts.schema);
  const content = typeof opts.content === "string" ? [{ type: "text" as const, text: opts.content }] : opts.content;
  const r = await callClaude({ model: opts.model, system: opts.system, content, jsonSchema: toStrictSchema(original), maxTokens: opts.maxTokens ?? 4000, effort: opts.effort });
  const parsed = opts.schema.safeParse(clampToSchema(r.json, original));
  if (!parsed.success) throw new AiError("The AI's answer didn't fit the page layout. Please try again.");
  return {
    data: parsed.data,
    usage: { model: opts.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicroUsd: costMicroUsd(opts.model, r.inputTokens, r.outputTokens) },
  };
}
