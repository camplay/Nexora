import { describe, expect, it } from "vitest";
import { blanksToNull, createTenantSchema, slugSchema } from "@/lib/validation";

describe("slugSchema", () => {
  it.each(["acme-lawn", "a", "boise-pro-wash-2"])("accepts %s", (s) => {
    expect(slugSchema.safeParse(s).success).toBe(true);
  });
  it.each(["-acme", "acme-", "Acme Lawn", "a".repeat(49), "admin", "ridgeline", "app"])("rejects %s", (s) => {
    expect(slugSchema.safeParse(s).success).toBe(false);
  });
  it("lowercases input", () => {
    expect(slugSchema.parse("ACME")).toBe("acme");
  });
});

describe("createTenantSchema", () => {
  it("requires a name", () => {
    const r = createTenantSchema.safeParse({ name: " ", slug: "x" });
    expect(r.success).toBe(false);
  });
  it("allows a blank owner email", () => {
    const r = createTenantSchema.safeParse({ name: "Acme", slug: "acme", ownerEmail: "" });
    expect(r.success).toBe(true);
  });
  it("rejects a bad owner email", () => {
    const r = createTenantSchema.safeParse({ name: "Acme", slug: "acme", ownerEmail: "not-an-email" });
    expect(r.success).toBe(false);
  });
});

describe("blanksToNull", () => {
  it("turns empty strings into null and keeps other values", () => {
    expect(blanksToNull({ a: "", b: "x", c: undefined })).toEqual({ a: null, b: "x", c: undefined });
  });
});
