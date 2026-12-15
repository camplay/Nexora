/**
 * Which pages of a site are custom designs (a full HTML document instead of blocks).
 * The proxy asks this for every client-site request, so answers are kept in memory for a
 * minute per server instance. Anything that goes wrong means "no custom pages", so a
 * lookup failure can only ever fall back to the normal block renderer.
 */

const TTL_MS = 60_000;
const MAX_ENTRIES = 500;
const cache = new Map<string, { paths: string[]; expires: number }>();

/** Paths a custom design never handles: Nexora's own pages on every client site. */
const RESERVED = /^(appointment(\/|$)|robots\.txt$|sitemap\.xml$)/;

export function isReservedSitePath(path: string) {
  return RESERVED.test(path);
}

async function fetchCustomPaths(key: string): Promise<string[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anon) return [];
  const res = await fetch(`${url}/rest/v1/rpc/site_custom_paths`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify({ p_key: key }),
    signal: AbortSignal.timeout(1500),
    cache: "no-store",
  });
  if (!res.ok) return [];
  const data: unknown = await res.json();
  return Array.isArray(data) ? data.filter((p): p is string => typeof p === "string") : [];
}

export async function customPathsFor(key: string): Promise<string[]> {
  const k = key.toLowerCase();
  if (!/^[a-z0-9.-]{1,253}$/.test(k)) return [];
  const now = Date.now();
  const hit = cache.get(k);
  if (hit && hit.expires > now) return hit.paths;
  let paths: string[] = hit?.paths ?? [];
  try {
    paths = await fetchCustomPaths(k);
  } catch {
    // Keep the last answer (or none) when the database is slow or unreachable.
  }
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  cache.set(k, { paths, expires: now + TTL_MS });
  return paths;
}

/** Same lookup rules as resolveSiteKey: platform subdomains map to their slug. */
export function lookupKey(rawKey: string) {
  const key = rawKey.toLowerCase();
  const sd = (process.env.NEXT_PUBLIC_SITES_DOMAIN ?? "").toLowerCase();
  return sd && key.endsWith(`.${sd}`) ? key.slice(0, -(sd.length + 1)) : key;
}
