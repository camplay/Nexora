import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ publicEnv: { NEXT_PUBLIC_SITE_URL: "https://app.example.com" }, serverEnv: () => ({}) }));
vi.mock("@/server/db/admin", () => ({ createServiceRoleClient: () => ({}) }));

import { siteFormSchema } from "@/lib/site-form";
import { ownerEmail } from "@/server/integrations/site-forms";

const base = { siteId: "6f1c2d4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f", name: "Dana", email: "", phone: "", message: "Need a quote" };

describe("siteFormSchema", () => {
  it("needs a phone or an email", () => {
    const r = siteFormSchema.safeParse(base);
    expect(r.success).toBe(false);
    expect(r.error!.issues[0].path).toEqual(["phone"]);
  });
  it("normalizes contact details and drops unknown tracking keys", () => {
    const r = siteFormSchema.parse({ ...base, phone: "(208) 555-0123", email: " Dana@Example.COM ", utm: { utm_source: "google", evil: "x" } });
    expect(r.phone).toBe("+12085550123");
    expect(r.email).toBe("dana@example.com");
    expect(r.utm).toEqual({ utm_source: "google" });
    expect(r.service).toBeNull();
  });
  it("rejects bad input", () => {
    expect(siteFormSchema.safeParse({ ...base, phone: "12345" }).success).toBe(false);
    expect(siteFormSchema.safeParse({ ...base, email: "nope" }).success).toBe(false);
    expect(siteFormSchema.safeParse({ ...base, email: "a@b.co", message: "" }).success).toBe(false);
    expect(siteFormSchema.safeParse({ ...base, email: "a@b.co", siteId: "x" }).success).toBe(false);
  });
});

describe("ownerEmail", () => {
  it("escapes what the visitor typed and links to the contact", () => {
    const data = siteFormSchema.parse({ ...base, name: "<b>Eve</b>", email: "eve@example.com", message: "<script>x</script>" });
    const mail = ownerEmail(
      { tenant_id: "t", tenant_slug: "blazin-lawns", business_name: "Blazin Lawns", site_name: "Blazin Lawns", contact_id: "c1", lead_id: "l1", new_contact: true, notify: ["o@example.com"] },
      data,
    );
    expect(mail.subject).toBe("New website message from <b>Eve</b>");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.html).toContain("/app/blazin-lawns/contacts/c1");
    expect(mail.text).toContain("They were added to your contacts");
  });
});

import { turnstileHostList } from "@/lib/site-form";
describe("turnstileHostList", () => {
  it("always includes the app's own host", () => {
    expect(turnstileHostList("https://nexora-phi-sooty.vercel.app", " BlazinLawns.com, ,www.x.com")).toEqual(["nexora-phi-sooty.vercel.app", "blazinlawns.com", "www.x.com"]);
    expect(turnstileHostList(undefined, undefined)).toEqual([]);
  });
});
