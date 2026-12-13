import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { briefingAgendaText, firstName, nextDay } from "@/lib/briefing";
import {
  SIGNAL_CAP, failingAutomations, isSignalKey, leadsDown, missedAppointments, pickSignals, uncontactedLeads, waitingTexts,
  type Signal,
} from "@/lib/signals";
import { bookingTimeProblem } from "@/lib/ai-actions";
import { aiStatus, creditHint } from "@/server/ai/credits";
import { cleanBriefing } from "@/server/ai/prompts/briefing";
import { assistantActionsFor } from "@/server/ai/prompts/business-ai";
import { toProposal, zonedToIso, type Proposal } from "@/server/ai/prompts/proposals";
import { newKnown } from "@/server/ai/context/records";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-12T18:00:00Z");
const C = "00000000-0000-4000-8000-0000000000c1";
const L = "00000000-0000-4000-8000-0000000000d1";
const SVC = "00000000-0000-4000-8000-0000000000a1";
const ago = (h: number) => new Date(NOW - h * HOUR).toISOString();

describe("signals", () => {
  it("flags a new lead nobody has reached, and not one that was called", () => {
    const leads = [{ id: L, title: "Mowing", contact_id: C, contact_name: "Pat Lee", created_at: ago(3) }];
    expect(uncontactedLeads(leads, [], NOW)).toHaveLength(1);
    expect(uncontactedLeads(leads, [{ contact_id: C, at: ago(1) }], NOW)).toHaveLength(0);
    // Too fresh to flag yet.
    expect(uncontactedLeads([{ ...leads[0], created_at: ago(1) }], [], NOW)).toHaveLength(0);
  });

  it("flags texts unread for over two hours", () => {
    const row = { id: C, contact_name: null, phone: "+12085550101", unread_count: 2, last_message_at: ago(3) };
    const [s] = waitingTexts([row], NOW);
    expect(s.title).toContain("+12085550101");
    expect(waitingTexts([{ ...row, unread_count: 0 }], NOW)).toHaveLength(0);
  });

  it("flags missed appointments until someone follows up", () => {
    const row = { id: L, service_name: "Tune-up", contact_id: C, contact_name: "Pat", ends_at: ago(5), status: "no_show" };
    expect(missedAppointments([row], [], NOW)[0].title).toContain("missed");
    expect(missedAppointments([row], [{ contact_id: C, at: ago(1) }], NOW)).toHaveLength(0);
    expect(missedAppointments([{ ...row, status: "scheduled", ends_at: ago(1) }], [], NOW)).toHaveLength(0);
  });

  it("needs repeated automation failures and a real drop in leads", () => {
    expect(failingAutomations([{ automation_id: C, name: "Welcome", failures: 1, last_error: null }])).toHaveLength(0);
    expect(failingAutomations([{ automation_id: C, name: "Welcome", failures: 3, last_error: "x" }])).toHaveLength(1);
    expect(leadsDown(2, 10, "2026-12-12")[0].title).toBe("New leads are down 80%");
    expect(leadsDown(6, 10, "2026-12-12")).toHaveLength(0);
    expect(leadsDown(0, 3, "2026-12-12")).toHaveLength(0);
  });

  it("ranks, dedupes, caps and skips what was put off", () => {
    const mk = (key: string, weight: number) => ({ key, weight, kind: "waiting_text", title: key, detail: "", path: "/", action: "" }) as Signal;
    const all = [mk("a", 10), mk("b", 90), mk("b", 90), mk("c", 50), mk("d", 1), mk("e", 2), mk("f", 3), mk("g", 4)];
    const { shown, more } = pickSignals(all, new Set(["c"]));
    expect(shown.map((s) => s.key)).toEqual(["b", "a", "g", "f", "e"]);
    expect(shown).toHaveLength(SIGNAL_CAP);
    expect(more).toBe(1);
  });

  it("accepts only real signal keys", () => {
    expect(isSignalKey(`uncontacted_lead:${C}`)).toBe(true);
    expect(isSignalKey("leads_down:2026-12-12")).toBe(true);
    expect(isSignalKey(`nope:${C}`)).toBe(false);
    expect(isSignalKey("uncontacted_lead:'; drop table x")).toBe(false);
  });
});

describe("times", () => {
  it("turns a local time into the right instant, across daylight saving", () => {
    expect(zonedToIso("2026-12-18T09:30", "America/Boise")).toBe("2026-12-18T16:30:00.000Z");
    expect(zonedToIso("2026-07-01T09:30", "America/Boise")).toBe("2026-07-01T15:30:00.000Z");
    expect(zonedToIso("2026-03-08T02:30", "America/Boise")).toBeNull(); // skipped hour
    expect(zonedToIso("tomorrow", "America/Boise")).toBeNull();
  });

  it("refuses bookings in the past or too far ahead", () => {
    expect(bookingTimeProblem(ago(-1), NOW)).toBeNull();
    expect(bookingTimeProblem(ago(1), NOW)).toMatch(/passed/);
    expect(bookingTimeProblem(ago(-24 * 200), NOW)).toMatch(/120 days/);
    expect(bookingTimeProblem("soon", NOW)).toMatch(/valid/);
  });

  it("rolls the day over, including month ends", () => {
    expect(nextDay("2026-12-31")).toBe("2027-01-01");
    expect(nextDay("2026-03-07")).toBe("2026-03-08");
  });
});

describe("new AI actions", () => {
  const base: Proposal = {
    type: "appointment.book", summary: "Book Pat", contactId: C, leadId: null, stageId: null, conversationId: null,
    title: null, body: null, tags: [], dueInDays: null, serviceId: SVC, startsAt: "2026-12-18T09:30", automation: null,
  };
  const known = newKnown();
  known.set(C, { kind: "contact", label: "Pat" });
  const opts = {
    known, allowed: ["appointment.book", "automation.draft"] as const, usageId: "u", key: "k", now: NOW,
    services: new Map([[SVC, "Tune-up"]]), timeZone: "America/Boise",
  };

  it("books only a known customer, a listed service and a future time", () => {
    expect(toProposal(base, opts)?.params).toMatchObject({ contactId: C, serviceId: SVC, serviceName: "Tune-up", startsAt: "2026-12-18T16:30:00.000Z" });
    expect(toProposal({ ...base, serviceId: C }, opts)).toBeNull();
    expect(toProposal({ ...base, contactId: L }, opts)).toBeNull();
    expect(toProposal({ ...base, startsAt: "2026-12-01T09:00" }, opts)).toBeNull();
  });

  it("drafts an automation with checked steps", () => {
    const p = toProposal({
      ...base, type: "automation.draft", title: "Thank you text",
      automation: { trigger: "appointment_completed", steps: [{ type: "wait", minutes: 60, text: null, dueDays: null }, { type: "text", minutes: null, text: "Thanks for having us!", dueDays: null }] },
    }, opts);
    expect(p?.params).toEqual({ name: "Thank you text", trigger: "appointment_completed", steps: [{ type: "wait", minutes: 60 }, { type: "text", body: "Thanks for having us!" }] });
    expect(toProposal({ ...base, type: "automation.draft", title: "x", automation: null }, opts)).toBeNull();
  });

  it("offers automation drafts to owners and admins only", () => {
    expect(assistantActionsFor(true)).toContain("automation.draft");
    expect(assistantActionsFor(false)).not.toContain("automation.draft");
    expect(assistantActionsFor(false)).toContain("appointment.book");
  });
});

describe("credits and briefing", () => {
  it("states costs in plain words", () => {
    expect(creditHint(0.4)).toBe("Under 1 credit");
    expect(creditHint(1)).toBe("About 1 credit");
    expect(creditHint(140)).toBe("About 140 credits");
  });

  it("says why AI can't run", () => {
    expect(aiStatus(false, null).state).toBe("not_connected");
    expect(aiStatus(true, { enabled: false, availableUnits: 5000 }).state).toBe("off");
    expect(aiStatus(true, { enabled: true, availableUnits: 500 }).state).toBe("no_credits");
    expect(aiStatus(true, { enabled: true, availableUnits: 5000 }).state).toBe("ready");
  });

  it("writes the agenda with first names and flags tight gaps", () => {
    const text = briefingAgendaText([
      { starts_at: "2026-12-12T17:00:00Z", ends_at: "2026-12-12T18:00:00Z", service: "Tune-up", name: "Pat Lee" },
      { starts_at: "2026-12-12T18:05:00Z", ends_at: "2026-12-12T19:00:00Z", service: "Repair", name: null },
    ], "America/Boise");
    expect(text).toContain("2 appointments today");
    expect(text).toContain("for Pat");
    expect(text).not.toContain("Lee");
    expect(text).toContain("only 5 min after");
    expect(briefingAgendaText([], "America/Boise")).toBe("No appointments today.");
    expect(firstName("  ")).toBe("a customer");
  });

  it("keeps only offered links", () => {
    const b = cleanBriefing({ headline: " Busy day ", points: [{ text: "Call Pat", path: "/contacts/1" }, { text: "x", path: "https://evil.test" }, { text: " ", path: null }] }, new Set(["/contacts/1"]));
    expect(b).toEqual({ headline: "Busy day", points: [{ text: "Call Pat", path: "/contacts/1" }, { text: "x", path: null }] });
  });
});
