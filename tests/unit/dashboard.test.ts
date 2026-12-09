import { describe, expect, it } from "vitest";
import { activityShowsBody, activityTitle } from "@/lib/activity";
import { canApprove } from "@/lib/ai-actions";
import { fillDays, formatKpi, kpiChange, summarizePipeline } from "@/lib/dashboard";

describe("overview helpers", () => {
  it("fills missing days with zero, in order", () => {
    const out = fillDays("2026-11-30", 3, [{ day: "2026-12-01", value: 4 }]);
    expect(out).toEqual([
      { day: "2026-11-30", value: 0 },
      { day: "2026-12-01", value: 4 },
      { day: "2026-12-02", value: 0 },
    ]);
  });

  it("counts open leads per open stage only, and ignores leads in unknown stages", () => {
    const stages = [
      { id: "a", name: "New", kind: "open" },
      { id: "b", name: "Quoted", kind: "open" },
      { id: "w", name: "Won", kind: "won" },
    ];
    const s = summarizePipeline(stages, [
      { stage_id: "a", value_cents: 1000 },
      { stage_id: "a", value_cents: null },
      { stage_id: "b", value_cents: 2500 },
      { stage_id: "w", value_cents: 9999 },
      { stage_id: "zzz", value_cents: 5 },
    ]);
    expect(s.stages.map((x) => [x.name, x.count, x.valueCents])).toEqual([["New", 2, 1000], ["Quoted", 1, 2500]]);
    expect(s.open).toBe(3);
    expect(s.openValueCents).toBe(3500);
  });

  it("describes changes against the previous period without inventing one", () => {
    expect(kpiChange({ value: 5, previous: null, format: "count" })).toBeNull();
    expect(kpiChange({ value: 5, previous: 5, format: "count" })).toEqual({ text: "Same as the 30 days before", up: null });
    expect(kpiChange({ value: 7, previous: 4, format: "count" })?.text).toBe("+3 vs the 30 days before");
    expect(kpiChange({ value: 0, previous: 150000, format: "money" })).toEqual({ text: "−$1,500 vs the 30 days before", up: false });
    expect(formatKpi({ value: 1234, format: "count" })).toBe("1,234");
  });
});

describe("activity wording", () => {
  const now = new Date("2026-12-09T18:00:00Z");
  it("reads the same on the Overview and the contact page", () => {
    expect(activityTitle({ type: "form", body: "hi", meta: { page: "/contact" } }, "America/Boise", now)).toBe("Website form on /contact");
    expect(activityTitle({ type: "stage_change", body: "Roof repair", meta: { from: "New", to: "Quoted" } }, "UTC", now)).toBe("Roof repair moved from New to Quoted");
    expect(activityTitle({ type: "ai", body: null, meta: { action_type: "task.create", autonomous: true } }, "UTC", now)).toBe("Task added by AI automatically");
    expect(activityTitle({ type: "call", body: "x", meta: {} }, "UTC", now)).toBe("Call");
  });
  it("hides bodies that the title already says", () => {
    expect(activityShowsBody("stage_change")).toBe(false);
    expect(activityShowsBody("note")).toBe(true);
  });
});

describe("approval rule", () => {
  it("needs an available type and the approver role", () => {
    expect(canApprove("staff", { available: true, approver_role: "staff" })).toBe(true);
    expect(canApprove("staff", { available: true, approver_role: "admin" })).toBe(false);
    expect(canApprove("viewer", { available: true, approver_role: null })).toBe(false);
    expect(canApprove("owner", { available: false, approver_role: null })).toBe(false);
    expect(canApprove("owner", undefined)).toBe(false);
  });
});
