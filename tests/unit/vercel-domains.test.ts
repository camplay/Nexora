import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkDomain, connectDomain, disconnectDomain, recordName, summarize, vercelDomainsConfigured } from "@/server/services/vercel-domains";

const domain = (over = {}) => ({ name: "www.acmelawn.com", apexName: "acmelawn.com", verified: true, ...over });
const config = (over = {}) => ({
  misconfigured: false,
  configuredBy: "CNAME",
  recommendedIPv4: [{ rank: 1, value: ["76.76.21.21"] }],
  recommendedCNAME: [{ rank: 2, value: "other.vercel-dns.com." }, { rank: 1, value: "abc123.vercel-dns-017.com." }],
  ...over,
});

describe("DNS help", () => {
  it("names records relative to the apex", () => {
    expect(recordName("acmelawn.com", "acmelawn.com")).toBe("@");
    expect(recordName("www.acmelawn.com", "acmelawn.com")).toBe("www");
    expect(recordName("_vercel.acmelawn.com", "acmelawn.com")).toBe("_vercel");
  });

  it("is active only when verified and DNS is right", () => {
    expect(summarize(domain(), config()).status).toBe("active");
    expect(summarize(domain(), config()).records).toEqual([]);
    expect(summarize(domain(), config({ misconfigured: true })).status).toBe("pending");
  });

  it("asks for the top-ranked CNAME on a subdomain", () => {
    const r = summarize(domain(), config({ misconfigured: true })).records;
    expect(r).toEqual([{ type: "CNAME", name: "www", value: "abc123.vercel-dns-017.com", why: expect.any(String) }]);
  });

  it("asks for an A record on the apex", () => {
    const r = summarize(domain({ name: "acmelawn.com" }), config({ misconfigured: true })).records;
    expect(r).toEqual([{ type: "A", name: "@", value: "76.76.21.21", why: expect.any(String) }]);
  });

  it("lists the ownership TXT record when Vercel needs proof", () => {
    const d = domain({ verified: false, verification: [{ type: "TXT", domain: "_vercel.acmelawn.com", value: "vc-domain-verify=www.acmelawn.com,abc", reason: "pending_domain_verification" }] });
    const s = summarize(d, config());
    expect(s.status).toBe("pending");
    expect(s.records[0]).toMatchObject({ type: "TXT", name: "_vercel", value: "vc-domain-verify=www.acmelawn.com,abc" });
  });
});

describe("Vercel API calls", () => {
  const fetchMock = vi.fn();
  const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("VERCEL_API_TOKEN", "test-token-123");
    vi.stubEnv("VERCEL_DOMAINS_PROJECT_ID", "prj_test");
    vi.stubEnv("VERCEL_DOMAINS_TEAM_ID", "team_test");
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("does nothing without a token", async () => {
    vi.stubEnv("VERCEL_API_TOKEN", "");
    expect(vercelDomainsConfigured()).toBe(false);
    expect(await connectDomain("www.acmelawn.com")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("adds the domain to the project, then reports DNS status", async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, domain()))
      .mockReturnValueOnce(reply(200, domain()))
      .mockReturnValueOnce(reply(200, config({ misconfigured: true })));
    const r = await connectDomain("www.acmelawn.com");
    expect(r?.status).toBe("pending");
    const [addUrl, addInit] = fetchMock.mock.calls[0];
    expect(String(addUrl)).toBe("https://api.vercel.com/v10/projects/prj_test/domains?teamId=team_test");
    expect(addInit).toMatchObject({ method: "POST", body: JSON.stringify({ name: "www.acmelawn.com" }) });
    expect(addInit.headers.Authorization).toBe("Bearer test-token-123");
    expect(String(fetchMock.mock.calls[2][0])).toContain("/v6/domains/www.acmelawn.com/config?teamId=team_test&projectIdOrName=prj_test");
  });

  it("reports a domain owned by another Vercel project as a problem", async () => {
    fetchMock
      .mockReturnValueOnce(reply(409, { error: { code: "domain_already_in_use", message: "Domain is already in use by another project" } }))
      .mockReturnValueOnce(reply(404, { error: { code: "not_found", message: "not found" } }));
    const r = await connectDomain("www.acmelawn.com");
    expect(r?.status).toBe("failed");
    expect(r?.message).toContain("already in use");
  });

  it("explains a bad token without leaking it", async () => {
    fetchMock.mockReturnValueOnce(reply(403, { error: { code: "forbidden", message: "Not authorized" } }));
    const r = await checkDomain("www.acmelawn.com");
    expect(r?.status).toBe("failed");
    expect(r?.message).toContain("Vercel token");
    expect(r?.message).not.toContain("test-token-123");
  });

  it("treats removing a domain that is already gone as done", async () => {
    fetchMock.mockReturnValueOnce(reply(404, { error: { code: "not_found", message: "nope" } }));
    await expect(disconnectDomain("www.acmelawn.com")).resolves.toBeUndefined();
  });
});
