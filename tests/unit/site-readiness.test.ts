import { describe, expect, it } from "vitest";
import { siteReadiness } from "@/site-engine/readiness";
import { parseSettings } from "@/site-engine/settings";
import { templatePages } from "@/site-engine/templates";
import { parseTheme } from "@/site-engine/theme";
import type { Business } from "@/site-engine/types";

const business = { name: "Acme", industry: null, timezone: "UTC", legal_name: null, phone: null, email: null, address_line1: null, address_line2: null, city: null, region: null, postal_code: null, country: null, service_area: null, hours: null, social: null } as Business;
const pages = (key: string) => templatePages(key, business).map((p, i) => ({ id: `p${i}`, path: p.path, sections: p.sections, seo: {} }));
const site = { status: "draft", theme: parseTheme({}), settings: parseSettings({}) };
const done = (list: ReturnType<typeof siteReadiness>) => Object.fromEntries(list.map((i) => [i.key, i.done]));

describe("site readiness", () => {
  it("a fresh template site has work to do, starting on the right pages", () => {
    const list = siteReadiness(site, pages("lawn"));
    expect(done(list)).toEqual({ logo: false, services: true, starter: false, photos: false, reviews: false, google: false, publish: false });
    expect(list.find((i) => i.key === "starter")?.pageId).toBe("p2"); // About page has "Tell your story"
  });

  it("is all done for a finished, live site", () => {
    const ps = pages("lawn").map((p) => ({
      ...p,
      seo: p.path === "" ? { description: "Lawn care in Boise." } : {},
      sections: (p.sections as { type: string; data: Record<string, unknown> }[]).map((s) => {
        if (s.type === "about") return { ...s, data: { ...s.data, body: "We started in 2010.", image: "https://x.test/a.jpg" } };
        if (s.type === "faq") return { ...s, data: { ...s.data, items: [] } };
        if (s.type === "testimonials") return { ...s, data: { ...s.data, items: [{ quote: "Great!", name: "Sam", detail: "", rating: "5" }] } };
        return s;
      }),
    }));
    const list = siteReadiness({ ...site, status: "live", theme: parseTheme({ logoUrl: "https://x.test/logo.png" }) }, ps);
    expect(list.filter((i) => !i.done).map((i) => i.key)).toEqual([]);
  });

  it("ignores hidden sections", () => {
    const ps = [{ id: "h", path: "", seo: {}, sections: [{ id: "a", type: "gallery", hidden: true, data: { items: [{ src: "https://x.test/1.jpg", alt: "" }] } }] }];
    expect(done(siteReadiness(site, ps)).photos).toBe(false);
  });
});
