import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/db/server", () => ({ createUserClient: vi.fn() }));
vi.mock("@/env", () => ({ publicEnv: { NEXT_PUBLIC_SITE_URL: "https://app.example.com" } }));

const { hashInviteToken, friendlyDbError } = await import("@/server/services/invitations");

describe("invitation tokens", () => {
  it("hashes to the 64-char hex format the database requires", () => {
    expect(hashInviteToken("abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken("abc")).toBe(hashInviteToken("abc"));
    expect(hashInviteToken("abc")).not.toBe(hashInviteToken("abd"));
  });
  it("never leaks raw database errors", () => {
    expect(friendlyDbError('duplicate key value violates unique constraint "tenants_slug_key"')).toBe("That web address is already taken.");
    expect(friendlyDbError("some internal detail")).toBe("Something went wrong. Please try again.");
  });
});
