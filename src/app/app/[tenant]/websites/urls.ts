import { publicEnv } from "@/env";
import type { DomainRow } from "@/server/services/sites";

export function liveUrl(site: { slug: string }, domains: DomainRow[] = []) {
  const primary = domains.find((d) => d.is_primary);
  return primary ? `https://${primary.hostname}` : `${publicEnv.NEXT_PUBLIC_SITE_URL}/sites/${site.slug}`;
}

export const previewUrl = (siteId: string, path = "") => `/preview/${siteId}${path ? `/${path}` : ""}`;

export const SITE_STATUS: Record<string, { label: string; tone: "neutral" | "success" | "warning" }> = {
  draft: { label: "Not published yet", tone: "neutral" },
  live: { label: "Live", tone: "success" },
  offline: { label: "Offline", tone: "warning" },
};
