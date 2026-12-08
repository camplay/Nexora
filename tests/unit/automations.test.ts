import { describe, expect, it } from "vitest";
import { automationSchema, cleanFilter, RECIPES, renderTemplate, waitLabel } from "@/lib/automations";

const ctx = { name: "Pat Lee", business: "Acme Lawn", reviewUrl: "https://g.page/r/acme/review", serviceName: "Mowing", startsAt: "2026-12-10T17:00:00Z", timeZone: "America/Boise" };

describe("renderTemplate", () => {
  it("fills the placeholders", () => {
    const r = renderTemplate("Hi {first_name}, thanks for choosing {business}! {review_link} ({service} {date} {time})", ctx);
    expect(r).toEqual({ ok: true, text: "Hi Pat, thanks for choosing Acme Lawn! https://g.page/r/acme/review (Mowing Thu, Dec 10 10:00 AM)" });
  });
  it("refuses to send a text with a placeholder it can't fill", () => {
    expect(renderTemplate("Review us: {review_link}", { ...ctx, reviewUrl: null })).toEqual({ ok: false, missing: "review_link" });
  });
  it("leaves unknown braces alone", () => {
    expect(renderTemplate("Use code {SAVE10}", ctx)).toEqual({ ok: true, text: "Use code {SAVE10}" });
  });
});

describe("automationSchema", () => {
  it("accepts every recipe", () => {
    for (const r of RECIPES) expect(automationSchema.safeParse(r.input).success, r.key).toBe(true);
  });
  it("refuses empty steps and silly waits", () => {
    expect(automationSchema.safeParse({ name: "x", trigger: "lead_created", steps: [] }).success).toBe(false);
    expect(automationSchema.safeParse({ name: "x", trigger: "lead_created", steps: [{ type: "wait", minutes: 0 }] }).success).toBe(false);
    expect(automationSchema.safeParse({ name: "x", trigger: "lead_created", steps: [{ type: "email" }] }).success).toBe(false);
  });
});

describe("cleanFilter", () => {
  it("keeps only the filter the trigger supports", () => {
    const f = { source: "website" as const, stage_id: "00000000-0000-0000-0000-000000000001" };
    expect(cleanFilter("lead_created", f)).toEqual({ source: "website" });
    expect(cleanFilter("lead_stage_changed", f)).toEqual({ stage_id: f.stage_id });
    expect(cleanFilter("appointment_completed", f)).toEqual({});
  });
});

it("labels waits", () => {
  expect(waitLabel(1440)).toBe("1 day");
  expect(waitLabel(5760)).toBe("4 days");
  expect(waitLabel(90)).toBe("90 minutes");
});
