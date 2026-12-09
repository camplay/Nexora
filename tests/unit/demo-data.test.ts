import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildDemoPayload, DEMO_TENANT } from "@/server/demo/data";
import { parseSections } from "@/site-engine/registry";
import { parseSettings } from "@/site-engine/settings";
import { themeSchema } from "@/site-engine/theme";
import { automationSchema } from "@/lib/automations";
import { ACTION_PARAMS, isRunnable } from "@/lib/ai-actions";
import { insightsSchema } from "@/server/ai/prompts/insights";

const now = new Date("2026-12-09T18:30:00Z");
const p = buildDemoPayload(now);
// Stand-ins for the ids the database fills in.
const fill = <T>(v: T): T =>
  JSON.parse(JSON.stringify(v).replace(/"@(me|pipeline|stage:[^"]+)"/g, () => `"${crypto.randomUUID()}"`));

// DEMO_PAYLOAD_OUT=/tmp/demo.json pnpm vitest run tests/unit/demo-data.test.ts writes the payload for a DB check.
if (process.env.DEMO_PAYLOAD_OUT) writeFileSync(process.env.DEMO_PAYLOAD_OUT, JSON.stringify(buildDemoPayload()));

describe("demo business payload", () => {
  it("is a clearly fictional business", () => {
    expect(DEMO_TENANT.slug).toMatch(/demo/);
    for (const c of p.contacts) {
      expect(c.phone).toMatch(/^\+1208555(01\d\d)$/);
      expect(c.email.endsWith("@example.com")).toBe(true);
    }
    expect(p.pages.every((pg) => pg.noindex)).toBe(true);
    expect(p.site.settings.footerText).toMatch(/not a real company/i);
  });

  it("has a valid website", () => {
    expect(themeSchema.safeParse(p.site.theme).success).toBe(true);
    expect(parseSettings(p.site.settings).headerCta.href).toBe("/book");
    for (const page of p.pages) {
      const r = parseSections(page.sections);
      expect(r.ok, `${page.path}: ${!r.ok && r.error}`).toBe(true);
    }
    expect(p.pages.map((x) => x.path)).toContain("");
  });

  it("uses unique ids and references rows it contains", () => {
    const ids = [p.site.id, ...p.pages.map((x) => x.id), ...p.contacts.map((x) => x.id), ...p.leads.map((x) => x.id as string),
      ...p.appointments.map((x) => x.id as string), ...p.conversations.map((x) => x.id as string)];
    expect(new Set(ids).size).toBe(ids.length);
    const contactIds = new Set(p.contacts.map((c) => c.id));
    for (const l of p.leads) expect(contactIds.has(l.contact_id as string)).toBe(true);
    for (const a of p.activities) expect(contactIds.has(a.contact_id as string)).toBe(true);
    const convIds = new Set(p.conversations.map((c) => c.id));
    for (const m of p.messages) expect(convIds.has(m.conversation_id as string)).toBe(true);
  });

  it("never double-books upcoming appointments", () => {
    const blocked = p.appointments
      .filter((a) => a.status === "scheduled")
      .map((a) => [new Date(a.starts_at as string).getTime() - 15 * 60_000, new Date(a.ends_at as string).getTime() + 15 * 60_000]);
    for (const [i, [s1, e1]] of blocked.entries()) {
      for (const [s2, e2] of blocked.slice(i + 1)) expect(s1 < e2 && s2 < e1).toBe(false);
      expect(s1).toBeGreaterThan(now.getTime());
    }
  });

  it("puts nothing that already happened in the future", () => {
    const past = [...p.contacts, ...p.leads, ...p.activities, ...p.messages, ...p.form_submissions]
      .map((r) => new Date((r as { created_at: string }).created_at).getTime());
    for (const t of past) expect(t).toBeLessThanOrEqual(now.getTime());
  });

  it("has automations and AI actions the app accepts", () => {
    for (const a of p.automations) expect(automationSchema.safeParse(fill(a)).success, a.name).toBe(true);
    for (const a of p.ai_actions) {
      expect(isRunnable(a.action_type)).toBe(true);
      const schema = ACTION_PARAMS[a.action_type as keyof typeof ACTION_PARAMS];
      expect(schema.safeParse(fill(a.params)).success, a.summary).toBe(true);
    }
    expect(insightsSchema.safeParse(p.insights.body).success).toBe(true);
  });
});
