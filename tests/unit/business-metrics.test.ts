import { describe, expect, it } from "vitest";
import { change, formatMetric, lastWeek, metricRows, metricsText, parseInsightPeriod, todayRange, type BusinessMetrics } from "@/lib/business-metrics";

function metrics(over: Partial<{ newLeads: number; won: number; lost: number; within1h: number; median: number | null; noShow: number; held: number }> = {}): BusinessMetrics {
  return {
    from: "2026-12-01T00:00:00Z", to: "2026-12-08T00:00:00Z", new_contacts: 4,
    leads: { new: over.newLeads ?? 10, by_source: { website: 6, phone: 4 }, top_services: [{ service: "Lawn mowing", count: 5 }], won: over.won ?? 3, won_value_cents: 45000, lost: over.lost ?? 1, open_now: 7, open_untouched_7d: 2 },
    response: { reached: 8, not_reached: 2, within_1h: over.within1h ?? 5, median_minutes: over.median === undefined ? 42 : over.median },
    appointments: { booked: 6, booked_online: 3, held: over.held ?? 4, scheduled: 1, cancelled: 1, no_show: over.noShow ?? 1 },
    texts: { received: 12, sent: 15, sent_automatically: 9 },
    tasks: { created: 5, done: 4, overdue_now: 2 },
  };
}

describe("business metrics", () => {
  it("computes rates and compares with the previous period", () => {
    const rows = metricRows(metrics(), metrics({ won: 1, lost: 3, median: 120 }));
    const winRate = rows.find((r) => r.key === "win_rate")!;
    expect(winRate.value).toBe(75);
    expect(winRate.previous).toBe(25);
    expect(change(winRate)).toEqual({ text: "+50 pts", good: true });
    const speed = rows.find((r) => r.key === "median_response")!;
    expect(change(speed)).toEqual({ text: "-1.3 hours", good: true });
    expect(rows.find((r) => r.key === "no_show_rate")!.value).toBe(20);
  });

  it("has no rate when there is nothing to divide by", () => {
    const rows = metricRows(metrics({ won: 0, lost: 0 }));
    expect(rows.find((r) => r.key === "win_rate")!.value).toBeNull();
    expect(change(rows[0])).toBeNull();
  });

  it("formats values for people", () => {
    expect(formatMetric(45000, "money")).toBe("$450");
    expect(formatMetric(42, "minutes")).toBe("42 min");
    expect(formatMetric(150, "minutes")).toBe("2.5 hours");
    expect(formatMetric(4320, "minutes")).toBe("3 days");
    expect(formatMetric(null, "count")).toBe("None");
  });

  it("writes counts only into the prompt", () => {
    const text = metricsText(metrics(), null, "the last 7 days");
    expect(text).toContain("New leads: 10");
    expect(text).toContain("website 6, phone 4");
    expect(text).toContain("Lawn mowing 5");
    expect(text).not.toContain("previous period");
  });

  it("only accepts known periods", () => {
    expect(parseInsightPeriod("7")).toBe(7);
    expect(parseInsightPeriod("365")).toBe(30);
    expect(parseInsightPeriod(undefined)).toBe(30);
  });

  it("finds last Monday-to-Monday week", () => {
    // Wednesday 2026-12-09
    const w = lastWeek(new Date("2026-12-09T15:00:00Z"));
    expect(w.from.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(w.to.toISOString()).toBe("2026-12-07T00:00:00.000Z");
    // On a Monday, the week that just ended.
    expect(lastWeek(new Date("2026-12-07T09:30:00Z")).from.toISOString()).toBe("2026-11-30T00:00:00.000Z");
  });

  it("finds today in the business's time zone", () => {
    // 3 AM UTC on Dec 9 is still Dec 8 in Boise (UTC-7).
    expect(todayRange("America/Boise", new Date("2026-12-09T03:00:00Z"))).toEqual({ start: "2026-12-08T07:00:00.000Z", end: "2026-12-09T07:00:00.000Z" });
    // The day clocks go back is 25 hours long.
    const fallBack = todayRange("America/Boise", new Date("2026-11-01T18:00:00Z"));
    expect(new Date(fallBack.end).getTime() - new Date(fallBack.start).getTime()).toBe(25 * 3_600_000);
  });
});
