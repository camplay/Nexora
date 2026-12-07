import { describe, expect, it } from "vitest";
import { roleAtLeast } from "@/server/auth/roles";

describe("roleAtLeast", () => {
  it("orders owner > admin > staff > viewer", () => {
    expect(roleAtLeast("owner", "admin")).toBe(true);
    expect(roleAtLeast("admin", "admin")).toBe(true);
    expect(roleAtLeast("staff", "admin")).toBe(false);
    expect(roleAtLeast("viewer", "staff")).toBe(false);
  });
});
