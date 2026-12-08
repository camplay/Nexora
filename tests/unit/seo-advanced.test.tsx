import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { newSection, parseSections, type ParsedSection } from "@/site-engine/registry";
import { pageSeoSchema, parseSettings, siteSettingsSchema } from "@/site-engine/settings";
import { buildMetadata } from "@/site-engine/seo";
import { imagesMissingAlt, pageText, seoChecks, seoScore } from "@/site-engine/seo-checks";
import { contentToPage } from "@/site-engine/content";
import { SitePageView } from "@/site-engine/render";
import type { RenderSite } from "@/site-engine/types";

const sections = (...s: ReturnType<typeof newSection>[]): ParsedSection[] => {
  const r = parseSections(s);
  if (!r.ok) throw new Error(r.error);
  return r.sections;
};

const site: RenderSite = {
  id: "s1", slug: "acme-lawn", name: "Acme Lawn",
  theme: (await import("@/site-engine/theme")).parseTheme({}),
  settings: parseSettings({ seo: { googleVerification: '<meta name="google-site-verification" content="abc_DEF-123" />', bingVerification: "B1NG" } }),
  business: { name: "Acme Lawn", legal_name: null, phone: null, email: null, website: null, industry: null, address_line1: null, address_line2: null, city: null, region: null, postal_code: null, country: null, service_area: [], hours: {} } as unknown as RenderSite["business"],
  pages: [], primaryDomain: null, basePath: "/sites/acme-lawn", origin: "https://nexora.example", preview: false, copyrightYear: 2026,
};

describe("advanced SEO settings", () => {
  it("pulls the code out of a pasted verification meta tag", () => {
    expect(site.settings.seo.googleVerification).toBe("abc_DEF-123");
    expect(siteSettingsSchema.safeParse({ seo: { googleVerification: '"><script>' } }).success).toBe(false);
  });

  it("keeps old saved settings and pages working", () => {
    expect(parseSettings({ seo: { titleSuffix: "x", description: "", ogImage: "" } }).seo.googleVerification).toBe("");
    expect(pageSeoSchema.parse({ title: "t", description: "", ogImage: "" }).focusKeyword).toBe("");
  });

  it("only accepts https canonical links", () => {
    expect(pageSeoSchema.safeParse({ canonical: "javascript:alert(1)" }).success).toBe(false);
    expect(pageSeoSchema.safeParse({ canonical: "https://acme.test/lawn" }).success).toBe(true);
  });

  it("puts verification codes, social text and a custom canonical into the page metadata", () => {
    const page = contentToPage("lawn", { title: "Lawn", seo: { ogTitle: "Share me", ogDescription: "Shared text", canonical: "https://acme.test/lawn" }, sections: [] });
    const m = buildMetadata(site, page);
    expect(m.verification).toEqual({ google: "abc_DEF-123", other: { "msvalidate.01": "B1NG" } });
    expect(m.openGraph).toMatchObject({ title: "Share me", description: "Shared text" });
    expect(m.alternates).toEqual({ canonical: "https://acme.test/lawn" });
  });

  it("adds a hidden main heading when the page doesn't start with a hero", () => {
    const page = contentToPage("about", { title: "About us", sections: [newSection("faq", { heading: "Questions", items: [{ question: "Q?", answer: "A." }] })] });
    const html = renderToStaticMarkup(<SitePageView site={site} page={page} />);
    expect(html.match(/<h1/g)?.length).toBe(1);
    expect(html).toContain("About us</h1>");
  });
});

describe("SEO checklist", () => {
  const hero = newSection("hero", { heading: "Lawn aeration in Boise", subheading: "Healthier grass" });

  it("flags missing title, description and hidden pages", () => {
    const checks = seoChecks({ title: "", description: "", path: "x", noindex: true, sections: [], focusKeyword: "", hasShareImage: false });
    const byId = Object.fromEntries(checks.map((c) => [c.id, c.status]));
    expect(byId).toMatchObject({ indexing: "bad", title: "bad", description: "bad", heading: "warn", share: "warn" });
    expect(seoScore(checks)).toBeLessThan(40);
  });

  it("checks the focus keyword everywhere it matters", () => {
    const checks = seoChecks({
      title: "Lawn Aeration in Boise | Acme Lawn",
      description: "Core lawn aeration in Boise for thicker, greener grass. Book online in minutes with Acme Lawn.",
      path: "services/lawn-aeration",
      noindex: false,
      sections: sections(hero),
      focusKeyword: "lawn aeration",
      hasShareImage: true,
    });
    const byId = Object.fromEntries(checks.map((c) => [c.id, c.status]));
    expect(byId).toMatchObject({ "kw-title": "good", "kw-description": "good", "kw-heading": "good", "kw-url": "good", "kw-body": "good", title: "good", description: "good" });
  });

  it("counts photos without descriptions and ignores links in the word count", () => {
    const s = sections(
      newSection("about", { heading: "About", body: "We mow lawns.", image: "https://x.test/a.jpg", imageAlt: "" }),
      newSection("gallery", { items: [{ src: "https://x.test/b.jpg", alt: "Striped lawn" }, { src: "https://x.test/c.jpg", alt: "" }] }),
    );
    expect(imagesMissingAlt(s)).toBe(2);
    expect(pageText(s)).not.toContain("https://");
  });
});

describe("description fallback", () => {
  it("builds one from the business details when nothing else is written", async () => {
    const { businessDescription } = await import("@/site-engine/seo");
    expect(businessDescription({ name: "Blazin Lawns", industry: "Lawn care and landscaping", city: "Boise", region: "ID", service_area: [], phone: null }))
      .toBe("Blazin Lawns: lawn care and landscaping in Boise, ID. Contact us online for a quote.");
    expect(businessDescription({ name: "Acme", industry: null, city: null, region: null, service_area: ["Eagle", "Meridian"], phone: "208-555-0100" }))
      .toBe("Acme: serving Eagle, Meridian. Call 208-555-0100 or contact us online.");
  });
});
