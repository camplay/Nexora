import { describe, expect, it } from "vitest";
import {
  addDays,
  appointmentSchema,
  blockedDatesSchema,
  bookingSettingsSchema,
  formatDuration,
  groupSlotsByDay,
  hoursWindowSchema,
  isoToTimeInZone,
  serviceSchema,
  siteBookingSchema,
  weekStart,
  zonedToIso,
} from "@/lib/booking";
import { pagePathSchema } from "@/site-engine/settings";

describe("time zone helpers", () => {
  it("turns a wall-clock time into the right instant, including across DST", () => {
    expect(zonedToIso("2026-12-16", "09:30", "America/Boise")).toBe("2026-12-16T16:30:00.000Z"); // MST, UTC-7
    expect(zonedToIso("2026-07-16", "09:30", "America/Boise")).toBe("2026-07-16T15:30:00.000Z"); // MDT, UTC-6
    expect(zonedToIso("2026-03-08", "10:00", "America/New_York")).toBe("2026-03-08T14:00:00.000Z"); // day DST starts
    expect(zonedToIso("2026-12-16", "25:00", "America/Boise")).toBeNull();
  });
  it("reads the time back in the business's zone", () => {
    expect(isoToTimeInZone("2026-12-16T16:30:00.000Z", "America/Boise")).toBe("09:30");
  });
  it("finds the Monday of a week and adds days", () => {
    expect(weekStart("2026-12-16")).toBe("2026-12-14"); // Wednesday -> Monday
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday -> Monday before
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });
  it("groups open times by the business's day, not UTC", () => {
    // 5:30 PM Boise on the 16th is already the 17th in UTC.
    const m = groupSlotsByDay(["2026-12-16T16:30:00Z", "2026-12-17T00:30:00Z"], "America/Boise");
    expect([...m.keys()]).toEqual(["2026-12-16"]);
    expect(m.get("2026-12-16")).toHaveLength(2);
  });
  it("formats durations", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(60)).toBe("1 hr");
    expect(formatDuration(90)).toBe("1 hr 30 min");
  });
});

describe("dashboard forms", () => {
  it("parses a service and its price", () => {
    const r = serviceSchema.parse({ name: " Mowing ", description: "", duration_min: "60", buffer_before_min: "0", buffer_after_min: "15", price: "$1,250.5", is_bookable: true });
    expect(r).toMatchObject({ name: "Mowing", description: null, duration_min: 60, buffer_after_min: 15, price: 125050 });
    expect(serviceSchema.safeParse({ name: "x", description: "", duration_min: "2", buffer_before_min: "0", buffer_after_min: "0", price: "", is_bookable: true }).success).toBe(false);
    expect(serviceSchema.safeParse({ name: "x", description: "", duration_min: "60", buffer_before_min: "0", buffer_after_min: "0", price: "abc", is_bookable: true }).success).toBe(false);
  });
  it("checks hours windows and blocked dates", () => {
    expect(hoursWindowSchema.safeParse({ weekday: "1", start: "09:00", end: "17:00" }).success).toBe(true);
    expect(hoursWindowSchema.safeParse({ weekday: "1", start: "17:00", end: "09:00" }).success).toBe(false);
    expect(hoursWindowSchema.safeParse({ weekday: "8", start: "09:00", end: "17:00" }).success).toBe(false);
    expect(blockedDatesSchema.parse({ starts_on: "2026-12-24", ends_on: "", reason: "" })).toEqual({ starts_on: "2026-12-24", ends_on: "2026-12-24", reason: null });
    expect(blockedDatesSchema.safeParse({ starts_on: "2026-12-24", ends_on: "2026-12-20", reason: "" }).success).toBe(false);
  });
  it("checks booking rules", () => {
    expect(bookingSettingsSchema.safeParse({ slot_interval_min: "30", min_notice_min: "120", max_days_ahead: "60", cancel_notice_min: "1440" }).success).toBe(true);
    expect(bookingSettingsSchema.safeParse({ slot_interval_min: "7", min_notice_min: "120", max_days_ahead: "60", cancel_notice_min: "1440" }).success).toBe(false);
  });
  it("needs a service or a job description for an appointment", () => {
    const base = { contactId: "00000000-0000-4000-8000-000000000001", date: "2026-12-16", time: "09:00", duration: "", address: "", notes: "", assignedTo: "" };
    expect(appointmentSchema.safeParse({ ...base, serviceId: "", serviceName: "" }).success).toBe(false);
    expect(appointmentSchema.safeParse({ ...base, serviceId: "", serviceName: "Fix sprinkler" }).success).toBe(true);
    expect(appointmentSchema.safeParse({ ...base, serviceId: "", serviceName: "x", duration: "3000" }).success).toBe(false);
  });
});

describe("website booking", () => {
  const ok = {
    siteId: "00000000-0000-4000-8000-000000000001",
    serviceId: "00000000-0000-4000-8000-000000000002",
    startsAt: "2026-12-16T16:30:00.000Z",
    name: "Pat",
    phone: "(208) 555-0101",
    email: "",
    address: null,
    notes: null,
    smsOptIn: true,
    website: "",
    turnstileToken: "",
  };
  it("normalizes the phone and empty fields", () => {
    const r = siteBookingSchema.parse(ok);
    expect(r.phone).toBe("+12085550101");
    expect(r.email).toBeNull();
    expect(r.address).toBeNull();
  });
  it("requires a mobile number and a real time", () => {
    expect(siteBookingSchema.safeParse({ ...ok, phone: "" }).success).toBe(false);
    expect(siteBookingSchema.safeParse({ ...ok, phone: "555-1234" }).success).toBe(false);
    expect(siteBookingSchema.safeParse({ ...ok, startsAt: "tomorrow" }).success).toBe(false);
  });
});

describe("reserved page addresses", () => {
  it("keeps appointment/ free for customers' links", () => {
    expect(pagePathSchema.safeParse("appointment").success).toBe(true);
    expect(pagePathSchema.safeParse("appointment/abc").success).toBe(false);
  });
});
