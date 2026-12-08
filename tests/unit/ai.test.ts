import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

// env.ts validates the public Supabase settings when it loads.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "sb_publishable_test_000000000000";
});
import { clampToSchema, toStrictSchema, trimToLength, zodToJsonSchema } from "@/lib/ai/json-schema";
import { AI_SECTION_TYPES, cleanGeneratedSite, generatedSiteSchema, siteBriefPrompt, type GeneratedSite } from "@/lib/ai/site-generation";
import { siteBriefSchema } from "@/lib/ai/site-brief";
import { AiProviderError, NO_USAGE, generateJson, setAiCallerForTests, type JsonRequest } from "@/server/integrations/anthropic";
import { parseSections } from "@/site-engine/registry";
import type { Business } from "@/site-engine/types";

const business: Business = {
  name: "Acme Lawn", industry: "lawn_care", timezone: "America/Boise", legal_name: null, phone: "(208) 555-0100", email: null,
  address_line1: null, address_line2: null, city: "Boise", region: "ID", postal_code: null, country: "US",
  service_area: ["Boise", "Meridian"], hours: {}, social: {},
};

describe("structured output schemas", () => {
  it("makes every object strict and drops limits Claude doesn't accept", () => {
    const strict = toStrictSchema(zodToJsonSchema(generatedSiteSchema));
    const text = JSON.stringify(strict);
    expect(text).not.toMatch(/maxLength|maxItems|minItems|"default"|\$schema/);
    const walk = (n: unknown): void => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (!n || typeof n !== "object") return;
      const o = n as Record<string, unknown>;
      if (o.type === "object") {
        expect(o.additionalProperties).toBe(false);
        expect(o.required).toEqual(Object.keys(o.properties as object));
      }
      Object.values(o).forEach(walk);
    };
    walk(strict);
  });

  it("keeps property names that look like schema keywords", () => {
    const strict = toStrictSchema(zodToJsonSchema(z.object({ format: z.string(), default: z.string() })));
    expect(Object.keys(strict.properties as object)).toEqual(["format", "default"]);
  });

  it("trims long text and lists to the original limits, inside the matching block type", () => {
    const original = zodToJsonSchema(generatedSiteSchema);
    const long = "word ".repeat(100);
    const value = {
      palette: "evergreen", headingFont: "inter", bodyFont: "inter",
      pages: [{ title: "Home", path: "", seoTitle: "", seoDescription: "", focusKeyword: "", sections: [{ type: "hero", data: { heading: long } }] }],
    };
    const out = clampToSchema(value, original) as typeof value;
    expect(out.pages[0].sections[0].data.heading.length).toBeLessThanOrEqual(120);
    expect(generatedSiteSchema.safeParse(out).success).toBe(true);
  });

  it("cuts at a word boundary", () => {
    expect(trimToLength("Weekly mowing and edging for Boise lawns", 20)).toBe("Weekly mowing and");
  });
});

describe("site generation", () => {
  it("never lets the AI write reviews or numbers", () => {
    expect(AI_SECTION_TYPES).not.toContain("testimonials");
    expect(AI_SECTION_TYPES).not.toContain("stats");
  });

  it("puts the owner's answers and phone in the prompt", () => {
    const brief = siteBriefSchema.parse({ name: "Acme Lawn", siteSlug: "acme", about: "We mow lawns.", services: "Mowing\nAeration", serviceArea: "", different: "", facts: "", tone: "friendly", pages: ["services"] });
    const prompt = siteBriefPrompt(brief, business, []);
    expect(prompt).toContain("Mowing\nAeration");
    expect(prompt).toContain("(208) 555-0100");
    expect(prompt).toContain("No photos are available");
    expect(prompt).toContain("Pages to create: Home, Services");
  });

  it("cleans the answer: paths, photos, links, blocks and a hidden reviews block", () => {
    const own = "https://x.supabase.co/storage/v1/object/public/site-media/t1/a.jpg";
    const site: GeneratedSite = generatedSiteSchema.parse({
      palette: "harbor", headingFont: "poppins", bodyFont: "inter",
      pages: [
        {
          title: "Home", path: "home", seoTitle: "Lawn care in Boise", seoDescription: "d", focusKeyword: "lawn care boise",
          sections: [
            { type: "hero", data: { heading: "Lawn care", image: own, primary: { label: "Services", href: "/services" }, secondary: { label: "Elsewhere", href: "https://evil.example" } } },
            { type: "gallery", data: { items: [{ src: "https://stock.example/x.jpg", alt: "x" }, { src: own, alt: "Mowed lawn" }] } },
            { type: "cta", data: { heading: "Call us", primary: { label: "Missing", href: "/pricing" } } },
          ],
        },
        { title: "Services", path: "Services!", seoTitle: "", seoDescription: "", focusKeyword: "", sections: [{ type: "services", data: { heading: "What we do" } }] },
        { title: "Services again", path: "services", seoTitle: "", seoDescription: "", focusKeyword: "", sections: [] },
      ],
    });
    const out = cleanGeneratedSite(site, new Set([own]));
    expect(out.pages.map((p) => p.path)).toEqual(["", "services", "services-again"]);
    const home = out.pages[0];
    const hero = home.sections[0].data as Record<string, { href?: string } | string>;
    expect(hero.image).toBe(own);
    expect((hero.primary as { href: string }).href).toBe("/services");
    expect((hero.secondary as { href: string }).href).toBe("");
    const gallery = home.sections[1].data as { items: { src: string }[] };
    expect(gallery.items.map((i) => i.src)).toEqual(["", own]);
    // Link to a page that doesn't exist and no contact page: dropped.
    const cta = home.sections.find((s) => s.type === "cta")!.data as { primary: { href: string } };
    expect(cta.primary.href).toBe("");
    // An empty reviews block sits hidden before the call to action for the owner to fill.
    const reviews = home.sections.find((s) => s.type === "testimonials")!;
    expect(reviews.hidden).toBe(true);
    expect(home.sections.indexOf(reviews)).toBe(home.sections.findIndex((s) => s.type === "cta") - 1);
    expect(home.seo.focusKeyword).toBe("lawn care boise");
    for (const p of out.pages) expect(parseSections(p.sections).ok).toBe(true);
  });
});

describe("Claude calls", () => {
  let last: JsonRequest | null = null;
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-0000000000000000");
  });
  afterEach(() => {
    setAiCallerForTests(null);
    vi.unstubAllEnvs();
    last = null;
  });

  it("sends a strict schema and returns clamped, validated data with its cost", async () => {
    setAiCallerForTests(async (req) => {
      last = req;
      return { json: { text: "x".repeat(50) }, usage: { ...NO_USAGE("claude-sonnet-5-5"), inputTokens: 100, outputTokens: 10 } };
    });
    const r = await generateJson({ model: "claude-sonnet-5-5", system: "s", content: "c", schema: z.object({ text: z.string().max(20) }), maxTokens: 100, timeoutMs: 1000 });
    expect(r.data.text).toHaveLength(20);
    expect(r.usage).toMatchObject({ model: "claude-sonnet-5-5", inputTokens: 100, outputTokens: 10 });
    expect(last!.maxTokens).toBe(100);
    expect(last!.jsonSchema).toMatchObject({ additionalProperties: false, required: ["text"] });
    expect(last!.content).toEqual([{ type: "text", text: "c" }]);
  });

  it("rejects answers that don't fit the schema, keeping the billed usage", async () => {
    setAiCallerForTests(async () => ({ json: { wrong: true }, usage: { ...NO_USAGE("claude-haiku-5-5"), inputTokens: 1, outputTokens: 1 } }));
    const err = await generateJson({ model: "claude-haiku-5-5", system: "s", content: "c", schema: z.object({ text: z.string() }), maxTokens: 10, timeoutMs: 1000 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect((err as AiProviderError).message).toMatch(/didn't fit/);
    expect((err as AiProviderError).usage.outputTokens).toBe(1);
  });
});
