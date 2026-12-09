import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";

/**
 * First-party page view counting (Phase 7 reporting). No cookies, no visitor ids: the
 * database only keeps a count per site, day, page and source.
 */
export async function countSiteView(v: { siteId: string; path: string; source: string; medium: string; campaign: string }) {
  const { error } = await createServiceRoleClient().rpc("site_count_view", {
    p_site: v.siteId, p_path: v.path, p_source: v.source, p_medium: v.medium, p_campaign: v.campaign,
  });
  if (error) throw new Error(error.message);
}
