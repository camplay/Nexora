import { describe, expect, it } from "vitest";
import {
  cleanSearch,
  contactSchema,
  dateInZoneToIso,
  dueState,
  formatMoney,
  formatPhone,
  isoToDateInZone,
  leadSchema,
  normalizePhone,
  parseMoney,
  parseTags,
  positionBetween,
} from "@/lib/crm";

describe("normalizePhone", () => {
  it.each([
    ["(208) 555-1234", "+12085551234"],
    ["208.555.1234", "+12085551234"],
    ["1-208-555-1234", "+12085551234"],
    ["+1 208 555 1234", "+12085551234"],
    ["+44 20 7946 0958", "+442079460958"],
    ["0044 20 7946 0958", "+442079460958"],
    ["208-555-1234 ext 12", "+12085551234"],
  ])("%s → %s", (input, out) => expect(normalizePhone(input)).toBe(out));

  it.each(["", "555-1234", "call me", "123-456-7890", "+0 123"])("rejects %j", (input) => expect(normalizePhone(input)).toBeNull());

  it("formats US numbers for display", () => {
    expect(formatPhone("+12085551234")).toBe("(208) 555-1234");
    expect(formatPhone("+442079460958")).toBe("+442079460958");
    expect(formatPhone(null)).toBe("");
  });
});

describe("tags, money, search", () => {
  it("parses tags", () => {
    expect(parseTags(" Weekly  Mowing, VIP,vip, ,")).toEqual(["weekly mowing", "vip"]);
  });
  it("parses money to cents", () => {
    expect(parseMoney("$1,250.50")).toBe(125050);
    expect(parseMoney("450")).toBe(45000);
    expect(parseMoney("0.5")).toBe(50);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("12.345")).toBeNaN();
    expect(parseMoney("abc")).toBeNaN();
  });
  it("formats money", () => {
    expect(formatMoney(45000)).toBe("$450");
    expect(formatMoney(125050)).toBe("$1,250.50");
    expect(formatMoney(null)).toBe("");
  });
  it("orders between neighbors", () => {
    expect(positionBetween(null, null)).toBe(0);
    expect(positionBetween(null, 3)).toBe(2);
    expect(positionBetween(3, null)).toBe(4);
    expect(positionBetween(1, 2)).toBe(1.5);
  });
  it("strips filter syntax from searches", () => {
    expect(cleanSearch("smith,email.eq.x)")).toBe("smith email eq x");
    expect(cleanSearch("50%_off")).toBe("50 off");
  });
});

describe("dates in the business's time zone", () => {
  it("stores noon local time", () => {
    expect(dateInZoneToIso("2026-12-10", "America/Boise")).toBe("2026-12-10T19:00:00.000Z");
    expect(dateInZoneToIso("2026-07-10", "America/Boise")).toBe("2026-07-10T18:00:00.000Z");
    expect(dateInZoneToIso("nope", "America/Boise")).toBeNull();
  });
  it("reads dates back in the zone", () => {
    expect(isoToDateInZone("2026-12-10T05:00:00Z", "America/Boise")).toBe("2026-12-09");
  });
  it("knows what's overdue", () => {
    const now = new Date("2026-12-10T20:00:00Z");
    expect(dueState(dateInZoneToIso("2026-12-09", "America/Boise"), now, "America/Boise")).toBe("overdue");
    expect(dueState(dateInZoneToIso("2026-12-10", "America/Boise"), now, "America/Boise")).toBe("today");
    expect(dueState(dateInZoneToIso("2026-12-11", "America/Boise"), now, "America/Boise")).toBe("upcoming");
    expect(dueState(null, now, "America/Boise")).toBe("none");
  });
});

describe("form schemas", () => {
  it("normalizes a contact", () => {
    const r = contactSchema.parse({ name: " Jo ", email: "JO@Example.com", phone: "208 555 1234", address: "", source: "phone", tags: "a, B" });
    expect(r).toEqual({ name: "Jo", email: "jo@example.com", phone: "+12085551234", address: null, source: "phone", tags: ["a", "b"] });
  });
  it("rejects bad contact fields", () => {
    const r = contactSchema.safeParse({ name: "", email: "nope", phone: "12", address: "", source: "manual", tags: "" });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["name", "email", "phone"]));
  });
  it("parses a lead value", () => {
    expect(leadSchema.parse({ title: "Cleanup", service: "", value: "1,200" })).toEqual({ title: "Cleanup", service: null, value: 120000 });
    expect(leadSchema.safeParse({ title: "Cleanup", service: "", value: "lots" }).success).toBe(false);
  });
});
