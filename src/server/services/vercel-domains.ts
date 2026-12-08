import "server-only";
import { z } from "zod";

// Connects customer domains to the Nexora project on Vercel, so Vercel serves the site on
// them and issues the SSL certificate. Server only: the token never reaches the browser.
//
// Env (server only, never NEXT_PUBLIC_):
//   VERCEL_API_TOKEN          a Vercel access token with access to the Nexora project
//   VERCEL_DOMAINS_PROJECT_ID the Nexora project id (prj_...)
//   VERCEL_DOMAINS_TEAM_ID    the team that owns the project (team_...), if it is in a team

const API = "https://api.vercel.com";

const envSchema = z.object({
  VERCEL_API_TOKEN: z.string().min(10),
  VERCEL_DOMAINS_PROJECT_ID: z.string().min(3),
  VERCEL_DOMAINS_TEAM_ID: z.string().min(3).optional(),
});
type VercelEnv = z.infer<typeof envSchema>;

function vercelEnv(): VercelEnv | null {
  const parsed = envSchema.safeParse({
    VERCEL_API_TOKEN: process.env.VERCEL_API_TOKEN || undefined,
    VERCEL_DOMAINS_PROJECT_ID: process.env.VERCEL_DOMAINS_PROJECT_ID || undefined,
    VERCEL_DOMAINS_TEAM_ID: process.env.VERCEL_DOMAINS_TEAM_ID || undefined,
  });
  return parsed.success ? parsed.data : null;
}

export function vercelDomainsConfigured() {
  return vercelEnv() !== null;
}

export class VercelApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

async function call<T>(env: VercelEnv, method: string, path: string, body?: unknown, query: Record<string, string> = {}): Promise<T> {
  const url = new URL(path, API);
  if (env.VERCEL_DOMAINS_TEAM_ID) url.searchParams.set("teamId", env.VERCEL_DOMAINS_TEAM_ID);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${env.VERCEL_API_TOKEN}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: string } } & T;
  if (!res.ok) throw new VercelApiError(json.error?.message ?? `Vercel returned ${res.status}`, res.status, json.error?.code);
  return json;
}

export type DnsRecord = { type: string; name: string; value: string; why: string };
export type DomainCheck = {
  status: "active" | "pending" | "failed";
  /** Plain-English summary for the domains table. */
  message: string;
  verified: boolean;
  misconfigured: boolean;
  configuredBy: string | null;
  records: DnsRecord[];
};

type ProjectDomain = {
  name: string;
  apexName: string;
  verified: boolean;
  verification?: { type: string; domain: string; value: string; reason: string }[];
};
type DomainConfig = {
  misconfigured: boolean;
  configuredBy: string | null;
  recommendedIPv4?: { rank: number; value: string[] }[];
  recommendedCNAME?: { rank: number; value: string }[];
};

const project = (env: VercelEnv) => encodeURIComponent(env.VERCEL_DOMAINS_PROJECT_ID);
const host = (hostname: string) => encodeURIComponent(hostname);

/** The DNS name to type at the registrar: "@" for the apex, otherwise the part before it. */
export function recordName(hostname: string, apexName: string) {
  if (hostname === apexName) return "@";
  return hostname.endsWith(`.${apexName}`) ? hostname.slice(0, -(apexName.length + 1)) : hostname;
}

/** Turns what Vercel reports into a status and the DNS records the customer still needs. */
export function summarize(domain: ProjectDomain, config: DomainConfig): DomainCheck {
  const records: DnsRecord[] = [];
  if (!domain.verified) {
    for (const v of domain.verification ?? []) {
      records.push({ type: v.type, name: recordName(v.domain, domain.apexName), value: v.value, why: "Proves you own the domain." });
    }
  }
  if (config.misconfigured) {
    const isApex = domain.name === domain.apexName;
    const ip = [...(config.recommendedIPv4 ?? [])].sort((a, b) => a.rank - b.rank)[0]?.value?.[0] ?? "76.76.21.21";
    const cname = [...(config.recommendedCNAME ?? [])].sort((a, b) => a.rank - b.rank)[0]?.value ?? "cname.vercel-dns.com";
    records.push(
      isApex
        ? { type: "A", name: "@", value: ip, why: "Points the domain at your website." }
        : { type: "CNAME", name: recordName(domain.name, domain.apexName), value: cname.replace(/\.$/, ""), why: "Points the domain at your website." },
    );
  }
  const active = domain.verified && !config.misconfigured;
  return {
    status: active ? "active" : "pending",
    message: active
      ? "Connected. Secure (https) certificate issued automatically."
      : !domain.verified
        ? "Waiting for the ownership record below."
        : "Waiting for the DNS record below. Changes can take up to a few hours to spread.",
    verified: domain.verified,
    misconfigured: config.misconfigured,
    configuredBy: config.configuredBy ?? null,
    records,
  };
}

function failed(message: string): DomainCheck {
  return { status: "failed", message, verified: false, misconfigured: true, configuredBy: null, records: [] };
}

function explain(e: unknown) {
  if (e instanceof VercelApiError) {
    if (e.status === 401 || e.status === 403) return "Vercel refused the request. Check the Vercel token and its access to the project.";
    if (e.status === 409) return `Vercel says: ${e.message}`;
    if (e.status === 400) return `Vercel says the domain isn't valid: ${e.message}`;
    return `Vercel error: ${e.message}`;
  }
  return "Couldn't reach Vercel. Try checking again in a minute.";
}

async function check(env: VercelEnv, hostname: string): Promise<DomainCheck> {
  let domain = await call<ProjectDomain>(env, "GET", `/v9/projects/${project(env)}/domains/${host(hostname)}`);
  if (!domain.verified) {
    try {
      domain = await call<ProjectDomain>(env, "POST", `/v9/projects/${project(env)}/domains/${host(hostname)}/verify`);
    } catch {
      // Not verifiable yet; the GET result above still lists the records to add.
    }
  }
  const config = await call<DomainConfig>(env, "GET", `/v6/domains/${host(hostname)}/config`, undefined, { projectIdOrName: env.VERCEL_DOMAINS_PROJECT_ID });
  return summarize(domain, config);
}

/** Adds the domain to the Vercel project (if it isn't there yet) and reports its status. */
export async function connectDomain(hostname: string): Promise<DomainCheck | null> {
  const env = vercelEnv();
  if (!env) return null;
  try {
    try {
      await call(env, "POST", `/v10/projects/${project(env)}/domains`, { name: hostname });
    } catch (e) {
      // Already on this project is fine; any other conflict (another project or account) is not.
      if (!(e instanceof VercelApiError && e.status === 409 && e.code === "domain_already_in_use_by_project")) {
        const onThisProject = await call<ProjectDomain>(env, "GET", `/v9/projects/${project(env)}/domains/${host(hostname)}`).then(() => true, () => false);
        if (!onThisProject) throw e;
      }
    }
    return await check(env, hostname);
  } catch (e) {
    return failed(explain(e));
  }
}

/** Re-checks DNS and SSL for a domain already connected. */
export async function checkDomain(hostname: string): Promise<DomainCheck | null> {
  const env = vercelEnv();
  if (!env) return null;
  try {
    return await check(env, hostname);
  } catch (e) {
    if (e instanceof VercelApiError && e.status === 404) return connectDomain(hostname);
    return failed(explain(e));
  }
}

/** Removes the domain from the Vercel project. A domain that is already gone counts as removed. */
export async function disconnectDomain(hostname: string): Promise<void> {
  const env = vercelEnv();
  if (!env) return;
  try {
    await call(env, "DELETE", `/v9/projects/${project(env)}/domains/${host(hostname)}`);
  } catch (e) {
    if (e instanceof VercelApiError && e.status === 404) return;
    throw new Error(explain(e));
  }
}
