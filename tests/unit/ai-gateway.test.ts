import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "sb_publishable_test_000000000000";
});

import { formatCredits } from "@/server/ai/credits";
import { AiRefusedError } from "@/server/ai/errors";
import { IMAGE_TOKENS, roughInputTokens } from "@/server/ai/estimate";
import { FEATURES } from "@/server/ai/features";
import { runAi, type AiCaller } from "@/server/ai/gateway";
import { setWalletForTests, type ReserveRequest, type WalletPort } from "@/server/ai/wallet";
import { AiProviderError, NO_USAGE, setAiCallerForTests, type ProviderUsage } from "@/server/integrations/anthropic";
import type { TenantContext } from "@/server/auth/tenant";

const ctx = {
  profile: { id: "u1", is_platform_admin: false },
  tenant: { id: "t1", name: "Acme", slug: "acme", status: "active", timezone: "America/Boise" },
  role: "owner",
  impersonationId: null,
  canWrite: true,
} as unknown as TenantContext;
const caller: AiCaller = { kind: "user", ctx };
const schema = z.object({ text: z.string() });

type Event = { step: string; detail?: unknown };
let events: Event[];
let reserveResult: Awaited<ReturnType<WalletPort["reserve"]>>;

const fakeWallet: WalletPort = {
  async reserve(as, req: ReserveRequest) {
    events.push({ step: "reserve", detail: { as, req } });
    return reserveResult;
  },
  async markStarted(usageId, providerRequestId) {
    events.push({ step: "started", detail: { usageId, providerRequestId } });
  },
  async settle(usageId, status, usage: ProviderUsage, code) {
    events.push({ step: "settle", detail: { usageId, status, usage, code } });
    return { creditUnits: 1530 };
  },
};

describe("AI gateway", () => {
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-0000000000000000");
    events = [];
    reserveResult = { ok: true, usageId: "use-1", reservedUnits: 6750, funding: "customer", availableUnits: 1000 };
    setWalletForTests(fakeWallet);
  });
  afterEach(() => {
    setWalletForTests(null);
    setAiCallerForTests(null);
    vi.unstubAllEnvs();
  });

  it("holds credits before calling Claude, then settles the real usage", async () => {
    setAiCallerForTests(async (req) => {
      events.push({ step: "claude" });
      expect(events.map((e) => e.step)).toEqual(["reserve", "claude"]);
      await req.onStart?.({ providerRequestId: "msg_1", usage: NO_USAGE(req.model) });
      return { json: { text: "hi" }, usage: { ...NO_USAGE(req.model), inputTokens: 1500, outputTokens: 200, cacheReadTokens: 1000 } };
    });
    const r = await runAi(caller, "field_rewrite", { system: "s", content: "c", schema });
    expect(r).toEqual({ data: { text: "hi" }, creditUnits: 1530, usageId: "use-1" });
    expect(events.map((e) => e.step)).toEqual(["reserve", "claude", "started", "settle"]);
    const reserve = events[0].detail as { as: string; req: ReserveRequest };
    expect(reserve.as).toBe("user");
    expect(reserve.req).toMatchObject({
      tenantId: "t1", feature: "field_rewrite", model: "claude-sonnet-5-5",
      maxOutputTokens: FEATURES.field_rewrite.maxOutputTokens, timeoutSeconds: FEATURES.field_rewrite.timeoutSeconds,
      promptVersion: FEATURES.field_rewrite.promptVersion,
    });
    expect(events[3].detail).toMatchObject({ status: "succeeded", usage: { inputTokens: 1500, outputTokens: 200, cacheReadTokens: 1000 } });
  });

  it("never calls Claude when the hold is refused", async () => {
    reserveResult = { ok: false, reason: "insufficient_credits", neededUnits: 7500, availableUnits: 5000 };
    const claude = vi.fn();
    setAiCallerForTests(claude);
    const err = await runAi(caller, "site_generate", { system: "s", content: "c", schema }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiRefusedError);
    expect((err as Error).message).toBe("Not enough AI credits: this needs up to 7.5 and 5 are left. Credits refill when your plan renews.");
    expect(claude).not.toHaveBeenCalled();
    expect(events.map((e) => e.step)).toEqual(["reserve"]);
  });

  it("settles a failed call with what Anthropic billed for it", async () => {
    setAiCallerForTests(async (req) => {
      throw new AiProviderError("too long", "max_tokens", { ...NO_USAGE(req.model), inputTokens: 3000, outputTokens: 1500 });
    });
    await expect(runAi(caller, "seo_suggest", { system: "s", content: "c", schema })).rejects.toThrow("too long");
    expect(events.at(-1)?.detail).toMatchObject({ status: "failed", code: "max_tokens", usage: { inputTokens: 3000, outputTokens: 1500 } });
  });

  it("settles an answer that fails validation as a billed failure", async () => {
    setAiCallerForTests(async (req) => ({ json: { wrong: 1 }, usage: { ...NO_USAGE(req.model), inputTokens: 10, outputTokens: 5 } }));
    await expect(runAi(caller, "alt_text", { system: "s", content: "c", schema })).rejects.toThrow(/didn't fit/);
    expect(events.at(-1)?.detail).toMatchObject({ status: "failed", code: "invalid_output", usage: { outputTokens: 5 } });
  });

  it("is switched off by AI_DISABLED before anything else", async () => {
    vi.stubEnv("AI_DISABLED", "true");
    await expect(runAi(caller, "field_rewrite", { system: "s", content: "c", schema })).rejects.toThrow(/paused/);
    expect(events).toEqual([]);
  });

  it("passes background triggers through as a system caller", async () => {
    setAiCallerForTests(async (req) => ({ json: { text: "ok" }, usage: NO_USAGE(req.model) }));
    await runAi({ kind: "system", tenantId: "t2", trigger: { type: "site_form", id: "f1" } }, "field_rewrite", { system: "s", content: "c", schema });
    expect(events[0].detail).toMatchObject({ as: "system", req: { tenantId: "t2", triggerType: "site_form", triggerId: "f1" } });
  });
});

describe("credit display and estimates", () => {
  it("formats units as credits", () => {
    expect(formatCredits(100)).toBe("0.1");
    expect(formatCredits(1530)).toBe("1.5");
    expect(formatCredits(300000)).toBe("300");
    expect(formatCredits(1_506_750)).toBe("1,506");
    expect(formatCredits(-5)).toBe("0");
  });

  it("overestimates input tokens, with a fixed allowance per image", () => {
    const text = "word ".repeat(1000); // 5,000 characters, about 1,250 real tokens
    expect(roughInputTokens("", [{ type: "text", text }])).toBeGreaterThan(1250 * 1.5);
    const withImage = roughInputTokens("", [{ type: "image", source: { type: "url", url: "https://x/y.jpg" } }]);
    expect(withImage).toBeGreaterThanOrEqual(IMAGE_TOKENS);
  });
});

describe("no AI outside the gateway", () => {
  // Only the gateway's own folder and the provider integration may touch the Anthropic SDK or
  // the integration module; everything else must go through runAi() so credits are held first.
  const root = path.resolve(__dirname, "../../src");
  const allowed = (f: string) => f.startsWith(path.join(root, "server/ai") + path.sep) || f === path.join(root, "server/integrations/anthropic.ts");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx|mts|js|mjs)$/.test(name)) files.push(full);
    }
  };
  walk(root);

  it("finds no direct imports of the provider", () => {
    const offenders = files.filter((f) => !allowed(f) && /from\s+["'](@anthropic-ai\/sdk[^"']*|[^"']*integrations\/anthropic)["']|require\(["']@anthropic-ai/.test(readFileSync(f, "utf8")));
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });

  it("every feature has a matching row in the AI migrations", () => {
    const dir = path.resolve(__dirname, "../../supabase/migrations");
    const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(path.join(dir, f), "utf8")).join("\n");
    for (const [key, def] of Object.entries(FEATURES)) {
      expect(sql).toMatch(new RegExp(`\\('${key}', '[^']+', '${def.minRole}'`));
    }
  });
});
