import { describe, expect, it } from "vitest";
import { canPublish, editAccess, sameStructure } from "@/lib/site-editing";

const base = { isPlatformAdmin: false, canWrite: true, siteEditing: "full" as const };

describe("editAccess", () => {
  it("gives owners and admins full access on a full site", () => {
    expect(editAccess({ ...base, role: "owner" })).toBe("full");
    expect(editAccess({ ...base, role: "admin" })).toBe("full");
  });
  it("limits owners to content on a content-only site", () => {
    expect(editAccess({ ...base, role: "owner", siteEditing: "content" })).toBe("content");
  });
  it("always limits staff to content and viewers to nothing", () => {
    expect(editAccess({ ...base, role: "staff" })).toBe("content");
    expect(editAccess({ ...base, role: "viewer" })).toBe("none");
  });
  it("gives platform admins full access, but nobody can write to a suspended business", () => {
    expect(editAccess({ ...base, role: "owner", isPlatformAdmin: true, siteEditing: "content" })).toBe("full");
    expect(editAccess({ ...base, role: "owner", canWrite: false })).toBe("none");
  });
  it("lets only owners, admins and platform admins publish", () => {
    expect(canPublish({ role: "admin", isPlatformAdmin: false, canWrite: true })).toBe(true);
    expect(canPublish({ role: "staff", isPlatformAdmin: false, canWrite: true })).toBe(false);
  });
});

describe("sameStructure", () => {
  const page = [
    { id: "a", type: "hero", hidden: false, data: { variant: "centered", heading: "Hi" } },
    { id: "b", type: "faq", hidden: false, data: { heading: "Q" } },
  ];
  it("allows word changes", () => {
    expect(sameStructure(page, [{ ...page[0], data: { variant: "centered", heading: "Hello" } }, page[1]])).toBe(true);
  });
  it("refuses added, removed, moved, hidden or restyled blocks", () => {
    expect(sameStructure(page, [page[0]])).toBe(false);
    expect(sameStructure(page, [page[1], page[0]])).toBe(false);
    expect(sameStructure(page, [page[0], { ...page[1], hidden: true }])).toBe(false);
    expect(sameStructure(page, [{ ...page[0], data: { variant: "split", heading: "Hi" } }, page[1]])).toBe(false);
  });
});

describe("sameStructure with older blocks", () => {
  it("lets a block without a saved layout gain the default one", () => {
    const before = [{ id: "a", type: "hero", hidden: false, data: { heading: "Hi" } }];
    expect(sameStructure(before, [{ id: "a", type: "hero", hidden: false, data: { variant: "centered", heading: "Hi" } }])).toBe(true);
  });
});
