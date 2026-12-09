import { describe, expect, it } from "vitest";
import { parseSections } from "@/site-engine/registry";
import { BLANK_TEMPLATE, suggestTemplate, templatePages, TEMPLATES } from "@/site-engine/templates";
import { PALETTES } from "@/site-engine/theme";
import type { Business } from "@/site-engine/types";

const business: Business = {
  name: "Acme Lawn", industry: "Lawn care", timezone: "America/Boise", legal_name: null, phone: "(208) 555-0100", email: null,
  address_line1: null, address_line2: null, city: "Boise", region: "ID", postal_code: null, country: "US", service_area: null, hours: null, social: null,
};

describe("website templates", () => {
  it.each([...TEMPLATES.map((t) => t.key), BLANK_TEMPLATE])("%s builds valid pages", (key) => {
    const pages = templatePages(key, business);
    expect(pages[0].path).toBe("");
    expect(new Set(pages.map((p) => p.path)).size).toBe(pages.length);
    for (const p of pages) expect(parseSections(p.sections).ok, `${key}/${p.path}`).toBe(true);
  });

  it("works without a phone number", () => {
    for (const t of TEMPLATES) {
      const pages = templatePages(t.key, { ...business, phone: null });
      for (const p of pages) expect(parseSections(p.sections).ok).toBe(true);
    }
  });

  it("uses real palettes", () => {
    for (const t of TEMPLATES) expect(PALETTES.some((p) => p.key === t.palette), t.key).toBe(true);
  });

  it("suggests a template from the industry", () => {
    expect(suggestTemplate("Lawn care")).toBe("lawn");
    expect(suggestTemplate("HVAC")).toBe("trades");
    expect(suggestTemplate("Hair salon")).toBe("salon");
    expect(suggestTemplate("Carpet cleaning")).toBe("cleaning");
    expect(suggestTemplate("Accounting")).toBeUndefined();
    expect(suggestTemplate(null)).toBeUndefined();
  });
});
