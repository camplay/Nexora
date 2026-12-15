import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";
import { MEDIA_BUCKET } from "@/lib/media";

/**
 * Deletes a deleted business's uploaded images (site-media/<tenant id>/...). Runs with the
 * service role because the storage policies check membership of a business that no longer
 * exists. Only called after admin_delete_tenant() succeeded. Returns how many files went.
 */
export async function deleteTenantMedia(tenantId: string): Promise<number> {
  if (!/^[0-9a-f-]{36}$/.test(tenantId)) throw new Error("Invalid business id.");
  const storage = createServiceRoleClient().storage.from(MEDIA_BUCKET);
  let removed = 0;
  // Remove in pages until the folder is empty (list returns at most `limit` names).
  for (let round = 0; round < 50; round++) {
    const { data, error } = await storage.list(tenantId, { limit: 1000 });
    if (error) throw new Error(error.message);
    const paths = (data ?? []).filter((f) => f.name).map((f) => `${tenantId}/${f.name}`);
    if (paths.length === 0) break;
    const { error: rmError } = await storage.remove(paths);
    if (rmError) throw new Error(rmError.message);
    removed += paths.length;
  }
  return removed;
}
