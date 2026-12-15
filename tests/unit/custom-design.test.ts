import { describe, expect, it } from "vitest";
import { prepareCustomDocument } from "@/site-engine/custom-document";
import { isReservedSitePath, lookupKey } from "@/site-engine/custom-routing";

const ctx = { siteId: "11111111-1111-4111-8111-111111111111", path: "", phone: "(208) 484-5290" };

describe("prepareCustomDocument", () => {
  it("adds the site context at the top of <head> and the beacon before </body>", () => {
    const out = prepareCustomDocument('<!DOCTYPE html><html><head lang="en"><title>x</title></head><body><p>hi</p></body></html>', ctx);
    expect(out).toMatch(/<head lang="en"><script>window\.NEXORA_SITE=\{"siteId":"11111111/);
    expect(out).toMatch(/\/api\/site-view[\s\S]*<\/script><\/body><\/html>$/);
  });

  it("escapes values so they cannot close the script element", () => {
    const out = prepareCustomDocument("<html><head></head><body></body></html>", { ...ctx, phone: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</script><script>alert(1)");
    expect(out).toContain("\\u003c/script>");
  });

  it("uses the last </body> and copes with documents missing tags", () => {
    const out = prepareCustomDocument("<html><head></head><body><template></body></template></body></html>", ctx);
    expect(out.lastIndexOf("/api/site-view")).toBeGreaterThan(out.indexOf("</template>"));
    expect(prepareCustomDocument("<p>bare</p>", ctx)).toMatch(/^<script>window\.NEXORA_SITE=[\s\S]*<p>bare<\/p><script>/);
  });

  it("skips the page-view beacon in draft previews", () => {
    expect(prepareCustomDocument("<html><head></head><body></body></html>", { ...ctx, preview: true })).not.toContain("/api/site-view");
  });
});

describe("custom routing", () => {
  it("never sends Nexora's own site pages to a custom design", () => {
    expect(isReservedSitePath("appointment/abc")).toBe(true);
    expect(isReservedSitePath("robots.txt")).toBe(true);
    expect(isReservedSitePath("sitemap.xml")).toBe(true);
    expect(isReservedSitePath("")).toBe(false);
    expect(isReservedSitePath("appointments-info")).toBe(false);
  });

  it("looks custom domains up by hostname and slugs by slug", () => {
    expect(lookupKey("www.gettaskhelp.com")).toBe("www.gettaskhelp.com");
    expect(lookupKey("Task-Help")).toBe("task-help");
  });
});
