import { describe, expect, it } from "vitest";
import { automationSchema } from "@/lib/automations";
import { formatValue, parseOptions, parseValue, parseValues, valueLines, type CustomField } from "@/lib/custom-fields";
import { INDUSTRY_PROFILES, industryProfile, planIsEmpty, planStarter, profileAutomations } from "@/lib/industries";
import { INDUSTRIES } from "@/lib/options";

const field = (over: Partial<CustomField>): CustomField => ({
  id: "00000000-0000-4000-8000-0000000000f1", entity: "contact", label: "Gate code", kind: "text", options: [], position: 1, ...over,
});

describe("industry starter setups", () => {
  it("has a profile for every industry, with valid automations and fields", () => {
    for (const i of INDUSTRIES) {
      const p = INDUSTRY_PROFILES[i];
      expect(p.services.length).toBeGreaterThan(0);
      for (const a of profileAutomations(p)) expect(automationSchema.safeParse(a).success, `${i}: ${a.name}`).toBe(true);
      for (const f of p.fields) {
        expect(f.label.length).toBeLessThanOrEqual(60);
        if (f.kind === "choice") expect(f.options!.length).toBeGreaterThanOrEqual(2);
      }
      expect(p.aiNotes.length).toBeLessThanOrEqual(2000);
    }
    expect(industryProfile("Basket weaving")).toBeNull();
    expect(industryProfile(null)).toBeNull();
  });

  it("only adds what the business doesn't have, matching names loosely", () => {
    const p = INDUSTRY_PROFILES.HVAC;
    const fresh = planStarter(p, { services: [], automations: [], fields: [], aiNotes: null });
    expect(fresh.services).toHaveLength(p.services.length);
    expect(fresh.aiNotes).toBe(p.aiNotes);
    const after = planStarter(p, {
      services: p.services.map((s) => ` ${s.name.toUpperCase()} `),
      automations: profileAutomations(p).map((a) => a.name),
      fields: p.fields.map((f) => ({ entity: f.entity, label: f.label.toLowerCase() })),
      aiNotes: "Our own notes",
    });
    expect(planIsEmpty(after)).toBe(true);
    // A field with the same name on the other kind of record is still added.
    const other = planStarter(p, { services: [], automations: [], fields: [{ entity: "lead", label: "Filter size" }], aiNotes: null });
    expect(other.fields.map((f) => f.label)).toContain("Filter size");
  });
});

describe("custom field values", () => {
  it("checks each kind", () => {
    expect(parseValue(field({}), "  1234 ")).toBe("1234");
    expect(parseValue(field({}), "")).toBeUndefined();
    expect(() => parseValue(field({}), "x".repeat(501))).toThrow(/too long/);
    expect(parseValue(field({ kind: "number" }), "1,500")).toBe(1500);
    expect(() => parseValue(field({ kind: "number", label: "Age" }), "old")).toThrow("Age needs a number.");
    expect(parseValue(field({ kind: "date" }), "2026-12-15")).toBe("2026-12-15");
    expect(() => parseValue(field({ kind: "date" }), "12/15/2026")).toThrow(/date/);
    expect(parseValue(field({ kind: "choice", options: ["Small", "Large"] }), "Large")).toBe("Large");
    expect(() => parseValue(field({ kind: "choice", options: ["Small", "Large"] }), "Huge")).toThrow(/choices/);
    expect(parseValue(field({ kind: "yes_no" }), "yes")).toBe(true);
    expect(parseValue(field({ kind: "yes_no" }), "no")).toBe(false);
    expect(parseValue(field({ kind: "yes_no" }), "")).toBeUndefined();
  });

  it("clears blanks and keeps other values", () => {
    const f = field({});
    const keep = "00000000-0000-4000-8000-0000000000f2";
    const next = parseValues([f], () => "", { [f.id]: "old", [keep]: 3 });
    expect(next).toEqual({ [keep]: 3 });
  });

  it("formats for display and AI, skipping stale values", () => {
    const n = field({ id: "00000000-0000-4000-8000-0000000000f3", label: "Age", kind: "number" });
    const y = field({ id: "00000000-0000-4000-8000-0000000000f4", label: "Dog", kind: "yes_no" });
    expect(formatValue(n, 12000)).toBe("12,000");
    expect(formatValue(n, "twelve")).toBeNull();
    expect(formatValue(field({ kind: "date" }), "2026-12-15")).toBe("Dec 15, 2026");
    expect(valueLines([n, y], { [n.id]: 3, [y.id]: false })).toEqual(["Age: 3", "Dog: No"]);
    expect(valueLines([n], null)).toEqual([]);
  });

  it("parses choices typed one per line or with commas", () => {
    expect(parseOptions("Small\n small, Large,\n\n Huge ")).toEqual(["Small", "Large", "Huge"]);
  });
});
