import { describe, expect, it } from "vitest";
import { cleanTouch, touchForPageView } from "@/lib/marketing/touch";

const now = new Date("2026-12-09T12:00:00Z");

describe("touchForPageView", () => {
  it("captures tags, click ids, referrer and landing page", () => {
    const t = touchForPageView(
      "https://acme.test/sites/acme/spring?utm_source=facebook&utm_medium=cpc&utm_campaign=spring&fbclid=AbC_1",
      "https://l.facebook.com/",
      undefined,
      now,
      "/sites/acme",
    );
    expect(t).toEqual({
      utm_source: "facebook",
      utm_medium: "cpc",
      utm_campaign: "spring",
      fbclid: "AbC_1",
      referrer_host: "l.facebook.com",
      landing_page: "/spring",
      landed_at: now.toISOString(),
    });
  });

  it("keeps the first landing when later pages carry nothing new", () => {
    const first = touchForPageView("https://acme.test/?utm_campaign=spring", "", undefined, now)!;
    const later = touchForPageView("https://acme.test/contact", "https://acme.test/", first, new Date("2026-12-09T12:05:00Z"));
    expect(later).toBe(first);
  });

  it("lets a new campaign landing replace the stored one", () => {
    const first = touchForPageView("https://acme.test/?utm_campaign=spring", "", undefined, now)!;
    const next = touchForPageView("https://acme.test/?gclid=xyz", "https://www.google.com/", first, now)!;
    expect(next.gclid).toBe("xyz");
    expect(next.utm_campaign).toBeUndefined();
  });

  it("ignores its own site as a referrer", () => {
    const t = touchForPageView("https://acme.test/", "https://acme.test/about", undefined, now)!;
    expect(t.referrer_host).toBeUndefined();
    expect(t.landing_page).toBe("/");
  });
});

describe("cleanTouch", () => {
  it("drops invalid parts instead of failing", () => {
    expect(cleanTouch({ gclid: "has spaces", utm_source: "ok", landing_page: "javascript:x", extra: "x" })).toEqual({ utm_source: "ok" });
    expect(cleanTouch("nope")).toBeUndefined();
    expect(cleanTouch({})).toBeUndefined();
  });
});
