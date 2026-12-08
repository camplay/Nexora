import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SECTIONS, SECTION_TYPES, newSection, parseSections } from "@/site-engine/registry";
import { contrastText, parseTheme, themeSchema, themeVars } from "@/site-engine/theme";
import { pagePathSchema, parseSettings } from "@/site-engine/settings";
import { buildMetadata, canonicalUrl, jsonLdString, structuredData } from "@/site-engine/seo";
import { contentToPage } from "@/site-engine/content";
import { SitePageView } from "@/site-engine/render";
import type { RenderSite } from "@/site-engine/types";

const site: RenderSite = {
  id: "00000000-0000-0000-0000-000000000001",
  slug: "acme-lawn",
  name: "Acme Lawn",
  theme: parseTheme({}),
  settings: parseSettings({ headerCta: { label: "Get a quote", href: "/contact" } }),
  business: {
    name: "Acme Lawn", industry: "Lawn care and landscaping", timezone: "America/Boise", legal_name: "Acme Lawn LLC",
    phone: "(208) 555-0100", email: "hi@acme.test", address_line1: "1 Main St", address_line2: null, city: "Boise",
    region: "ID", postal_code: "83702", country: "US", service_area: ["Boise", "Meridian"],
    hours: { mon: { open: "08:00", close: "17:00" } }, social: { facebook: "https://facebook.com/acme" },
  },
  pages: [
    { path: "", title: "Home", show_in_nav: true, noindex: false, updated_at: "2026-12-08T00:00:00Z" },
    { path: "contact", title: "Contact", show_in_nav: true, noindex: false, updated_at: "2026-12-08T00:00:00Z" },
  ],
  primaryDomain: null,
  basePath: "/sites/acme-lawn",
  origin: "https://nexora.example",
  preview: false,
  copyrightYear: 2026,
};

describe("section registry", () => {
  it("every section type has fields, variants and valid defaults", () => {
    for (const t of SECTION_TYPES) {
      const def = SECTIONS[t];
      expect(def.fields.length).toBeGreaterThan(0);
      expect(Object.keys(def.variants).length).toBeGreaterThan(0);
      expect(def.schema.safeParse({}).success).toBe(true);
    }
  });

  it("rejects unknown types, bad links and javascript: URLs", () => {
    expect(parseSections([{ id: "abcdef12", type: "nope", data: {} }]).ok).toBe(false);
    expect(parseSections([{ id: "abcdef12", type: "hero", data: { primary: { label: "x", href: "javascript:alert(1)" } } }]).ok).toBe(false);
    expect(parseSections([{ id: "abcdef12", type: "hero", data: { image: "http://insecure.test/a.jpg" } }]).ok).toBe(false);
    expect(parseSections([{ id: "abcdef12", type: "hero", data: { primary: { label: "Call", href: "tel:+12085550100" } } }]).ok).toBe(true);
  });

  it("rejects duplicate block ids and over-long pages", () => {
    const s = newSection("hero");
    expect(parseSections([s, s]).ok).toBe(false);
    expect(parseSections(Array.from({ length: 41 }, () => newSection("richText"))).ok).toBe(false);
  });
});

describe("theme", () => {
  it("only accepts hex colors and known fonts", () => {
    expect(themeSchema.safeParse({ colors: { primary: "red;}body{display:none" } }).success).toBe(false);
    expect(themeSchema.safeParse({ fonts: { heading: "Comic Sans" } }).success).toBe(false);
    expect(parseTheme({ colors: { primary: "#ABCDEF" } }).colors.primary).toBe("#abcdef");
  });
  it("picks readable text on dark and light colors", () => {
    expect(contrastText("#0b1220")).toBe("#ffffff");
    expect(contrastText("#f8fafc")).toBe("#0b0f14");
    expect(themeVars(parseTheme({}))["--site-primary"]).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("page paths", () => {
  it("normalizes and validates", () => {
    expect(pagePathSchema.parse("/Services/Lawn-Care/")).toBe("services/lawn-care");
    expect(pagePathSchema.safeParse("bad path").success).toBe(false);
    expect(pagePathSchema.safeParse("sitemap.xml").success).toBe(false);
  });
});

describe("seo", () => {
  const page = contentToPage("", {
    title: "Home",
    seo: {},
    sections: [
      newSection("hero", { heading: "Lawn care in Boise", subheading: "Weekly mowing and cleanups." }),
      newSection("services", { items: [{ name: "Mowing", description: "Weekly" }] }),
      newSection("faq", { items: [{ question: "Do you edge?", answer: "Yes." }] }),
    ],
  });

  it("builds canonical URLs on the platform host or the primary domain", () => {
    expect(canonicalUrl(site, "contact")).toBe("https://nexora.example/sites/acme-lawn/contact");
    expect(canonicalUrl({ ...site, primaryDomain: "www.acme.test" }, "")).toBe("https://www.acme.test");
  });

  it("uses the hero text as a fallback description and marks previews noindex", () => {
    const m = buildMetadata(site, page);
    expect(m.description).toBe("Weekly mowing and cleanups.");
    expect(buildMetadata({ ...site, preview: true }, page).robots).toMatchObject({ index: false });
  });

  it("emits LocalBusiness, Service and FAQ structured data", () => {
    const types = structuredData(site, page).map((d) => d["@type"]);
    expect(types).toEqual(["LandscapingBusiness", "Service", "FAQPage"]);
    expect(jsonLdString({ a: "</script>" })).not.toContain("</script>");
  });

  it("renders every section without errors and escapes user text", () => {
    const all = contentToPage("", {
      title: "Home",
      sections: SECTION_TYPES.map((t) => newSection(t, t === "richText" ? { heading: "<script>alert(1)</script>", body: "Hello" } : {})),
    });
    const html = renderToStaticMarkup(<SitePageView site={site} page={all} />);
    expect(html).toContain("Acme Lawn");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain('href="/sites/acme-lawn/contact"');
    expect(html).toContain("application/ld+json");
  });
});
