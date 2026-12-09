import { describe, expect, it } from "vitest";
import { campaignSchema, formatCents, formatRoas, linkSchema, ratios, slugify, spendSchema, trackedUrl } from "@/lib/marketing/campaigns";

describe("campaign rules", () => {
  it("makes link-safe slugs", () => {
    expect(slugify("Spring Cleanup 2027!")).toBe("spring-cleanup-2027");
    expect(slugify("  Café  Days ")).toBe("cafe-days");
    expect(slugify("x".repeat(80))).toHaveLength(60);
  });

  it("parses the campaign form", () => {
    const r = campaignSchema.safeParse({
      name: "Spring cleanup", slug: "Spring Cleanup", goal: "leads", channel: "paid_social", status: "active",
      startsOn: "2027-03-01", endsOn: "2027-02-01", budget: "$1,250.50", notes: "",
    });
    expect(r.success).toBe(false);
    const ok = campaignSchema.parse({
      name: "Spring cleanup", slug: "Spring Cleanup", goal: "leads", channel: "paid_social", status: "active",
      startsOn: "2027-03-01", endsOn: "", budget: "$1,250.50", notes: "",
    });
    expect(ok).toMatchObject({ slug: "spring-cleanup", budget: 125050, endsOn: null, notes: null });
  });

  it("checks links", () => {
    expect(linkSchema.safeParse({ label: "Ad", destination: "javascript:alert(1)", source: "facebook", medium: "cpc", content: "", term: "" }).success).toBe(false);
    expect(linkSchema.safeParse({ label: "Ad", destination: "https://acme.test/", source: "Face Book", medium: "cpc", content: "", term: "" }).success).toBe(false);
  });

  it("builds tracked urls, replacing old tags", () => {
    const url = trackedUrl(
      { destination: "https://acme.test/spring?x=1&utm_source=old", utm_source: "facebook", utm_medium: "cpc", utm_content: "blue" },
      "spring-cleanup",
    );
    expect(url).toBe("https://acme.test/spring?x=1&utm_source=facebook&utm_medium=cpc&utm_campaign=spring-cleanup&utm_content=blue");
  });

  it("parses spend", () => {
    expect(spendSchema.parse({ month: "2026-12", channel: "offline", amount: "300", note: "" })).toMatchObject({ amount: 30000 });
    expect(spendSchema.safeParse({ month: "2026-12", channel: "offline", amount: "", note: "" }).success).toBe(false);
  });
});

describe("report maths", () => {
  it("works out cost per lead, per customer and return on spend", () => {
    expect(ratios({ leads: 4, booked: 2, won: 1, revenue_cents: 90000, spend_cents: 30000 })).toEqual({
      cpl: 7500, cac: 30000, roas: 3, bookedRate: 0.5, wonRate: 0.25,
    });
    expect(ratios({ leads: 0, booked: 0, won: 0, revenue_cents: 0, spend_cents: 0 })).toEqual({
      cpl: null, cac: null, roas: null, bookedRate: null, wonRate: null,
    });
  });

  it("formats money and ROAS", () => {
    expect(formatCents(7550)).toBe("$75.50");
    expect(formatCents(30000)).toBe("$300");
    expect(formatCents(null)).toBe("–");
    expect(formatRoas(3)).toBe("3.0x");
    expect(formatRoas(12.4)).toBe("12x");
  });
});
