import { describe, expect, it } from "vitest";
import { ACTION_PARAMS, checkOutboundText, describeParams, EDITABLE_FIELD, isRunnable, modesUpTo } from "@/lib/ai-actions";

const allow = { hosts: ["blazinlawns.com", "nexora-phi-sooty.vercel.app"], phones: ["+12085550100", "+12085550111"], emails: [] };

describe("checkOutboundText", () => {
  it("passes a plain reply", () => {
    expect(checkOutboundText("Thanks Pat! We can come Tuesday morning. Does 9am work?", allow)).toEqual([]);
  });

  it("allows the business's own links and numbers", () => {
    expect(checkOutboundText("Book at https://blazinlawns.com/book or www.blazinlawns.com, or call (208) 555-0100.", allow)).toEqual([]);
    expect(checkOutboundText("Pick a time: https://book.blazinlawns.com/x", allow)).toEqual([]);
  });

  it("flags links to other sites, even look-alikes", () => {
    expect(checkOutboundText("Pay here: https://evil.example.com/pay", allow)).toHaveLength(1);
    expect(checkOutboundText("See blazinlawns.com.evil.io now", allow)).toHaveLength(1);
    expect(checkOutboundText("Visit bit.ly/abc", allow)).toHaveLength(1);
  });

  it("flags other phone numbers and any email address", () => {
    expect(checkOutboundText("Call my cousin at 208-555-0199", allow)).toHaveLength(1);
    expect(checkOutboundText("Email jane@other.com", allow)).toHaveLength(1);
  });

  it("flags long messages", () => {
    expect(checkOutboundText("a".repeat(481), allow)[0]).toMatch(/longer than 480/);
  });
});

describe("action params", () => {
  it("accepts good details and refuses bad ones", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(ACTION_PARAMS["task.create"].safeParse({ title: "Call back" }).success).toBe(true);
    expect(ACTION_PARAMS["task.create"].safeParse({ title: "" }).success).toBe(false);
    expect(ACTION_PARAMS["sms.send"].safeParse({ conversationId: id, body: "x".repeat(481) }).success).toBe(false);
    expect(ACTION_PARAMS["contact.update"].safeParse({ contactId: id }).success).toBe(false);
    const phone = ACTION_PARAMS["contact.update"].safeParse({ contactId: id, phone: "(208) 555-0123" });
    expect(phone.success && phone.data.phone).toBe("+12085550123");
    expect(ACTION_PARAMS["contact.tag"].safeParse({ contactId: id, tags: ["VIP"] }).data?.tags).toEqual(["vip"]);
  });

  it("knows which actions can run", () => {
    expect(isRunnable("sms.send")).toBe(true);
    expect(isRunnable("site.publish")).toBe(false);
    expect(isRunnable("toString")).toBe(false);
  });

  it("editable fields exist on their schemas", () => {
    for (const [type, field] of Object.entries(EDITABLE_FIELD)) {
      const shape = (ACTION_PARAMS[type as keyof typeof ACTION_PARAMS] as unknown as { shape: Record<string, unknown> }).shape;
      expect(shape[field!.key], type).toBeDefined();
    }
  });
});

describe("modes and descriptions", () => {
  it("offers modes up to Nexora's ceiling", () => {
    expect(modesUpTo("approval")).toEqual(["off", "advisory", "approval"]);
    expect(modesUpTo("autonomous")).toHaveLength(4);
  });

  it("describes details in plain words", () => {
    expect(describeParams("contact.tag", { tags: ["vip", "spring"] })).toEqual([{ label: "Tags", value: "vip, spring" }]);
    expect(describeParams("sms.send", { body: "Hi" })).toEqual([{ label: "Text", value: "Hi" }]);
  });
});
