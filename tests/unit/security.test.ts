import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ server: {} as Record<string, string | undefined>, domains: [] as { site_id: string; hostname: string }[] }));

vi.mock("@/env", () => ({
  publicEnv: { NEXT_PUBLIC_SITE_URL: "https://app.example.com", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAsitekey" },
  serverEnv: () => env.server,
}));
vi.mock("@/server/db/admin", () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const filters: Record<string, string> = {};
      const q = {
        select: () => q,
        eq: (col: string, val: string) => ((filters[col] = val), q),
        limit: async () => ({ data: env.domains.filter((d) => d.site_id === filters.site_id && d.hostname === filters.hostname), error: null }),
      };
      return q;
    },
  }),
}));

import { safeRedirectPath } from "@/lib/safe-redirect";
import { hashIp, turnstileNeeded } from "@/server/integrations/site-forms";

describe("safeRedirectPath", () => {
  it("keeps same-site paths with query and hash", () => {
    expect(safeRedirectPath("/app/acme/leads?x=1#top")).toBe("/app/acme/leads?x=1#top");
    expect(safeRedirectPath("/invite/abc")).toBe("/invite/abc");
  });
  it.each(["//evil.com", "/\\evil.com", "/\\/evil.com", "\\\\evil.com", "/\t/evil.com", "/\n/evil.com", "https://evil.com", "evil.com", "", null, 42])(
    "refuses %j",
    (bad) => {
      expect(safeRedirectPath(bad)).toBe("/continue");
    },
  );
  it("uses the given fallback", () => {
    expect(safeRedirectPath("//x", "/admin")).toBe("/admin");
  });
});

describe("turnstileNeeded", () => {
  const site = "6f1c2d4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
  beforeEach(() => {
    env.server = { TURNSTILE_SECRET_KEY: "0x4AAAAAAAsecret", TURNSTILE_HOSTNAMES: "listed-client.com" };
    env.domains = [{ site_id: site, hostname: "unlisted-client.com" }];
  });
  it("is never needed when Turnstile isn't set up", async () => {
    env.server = {};
    expect(await turnstileNeeded(null, site)).toBe(false);
  });
  it("is needed with no Origin host", async () => {
    expect(await turnstileNeeded(null, site)).toBe(true);
  });
  it("is needed on listed hosts and the app's own host", async () => {
    expect(await turnstileNeeded("listed-client.com", site)).toBe(true);
    expect(await turnstileNeeded("app.example.com", site)).toBe(true);
  });
  it("is skipped only on this site's own unlisted domain", async () => {
    expect(await turnstileNeeded("unlisted-client.com", site)).toBe(false);
    expect(await turnstileNeeded("unlisted-client.com", "00000000-0000-0000-0000-000000000000")).toBe(true);
    expect(await turnstileNeeded("made-up.example", site)).toBe(true);
  });
});

describe("hashIp", () => {
  it("prefers the dedicated salt", () => {
    env.server = { SUPABASE_SERVICE_ROLE_KEY: "service-role-key-xxxxxxxx" };
    const a = hashIp("1.2.3.4", "s");
    env.server = { SUPABASE_SERVICE_ROLE_KEY: "service-role-key-xxxxxxxx", IP_HASH_SALT: "a-separate-salt-1234" };
    expect(hashIp("1.2.3.4", "s")).not.toBe(a);
  });
});
