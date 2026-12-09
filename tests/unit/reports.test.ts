import { describe, expect, it } from "vitest";
import { addDays, dayRange, shortDay, sourceLabel } from "@/lib/reports";

describe("reports helpers", () => {
  it("adds days across months and years", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("ends the range on today in the business's time zone, today included", () => {
    // 03:00 UTC on Dec 9 is still Dec 8 in Boise.
    const now = new Date("2026-12-09T03:00:00Z");
    expect(dayRange(7, "America/Boise", now)).toEqual({ from: "2026-12-02", to: "2026-12-08" });
    expect(dayRange(7, "UTC", now)).toEqual({ from: "2026-12-03", to: "2026-12-09" });
  });
  it("formats days without shifting them", () => {
    expect(shortDay("2026-12-01")).toBe("Dec 1");
  });
  it("labels sources", () => {
    expect(sourceLabel("", "")).toBe("Direct or unknown");
    expect(sourceLabel("google.com", "")).toBe("google.com");
    expect(sourceLabel("facebook", "cpc")).toBe("facebook (cpc)");
  });
});
