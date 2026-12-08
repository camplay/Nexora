import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";

/**
 * Nightly AI credit housekeeping: closes holds left by requests that never finished (the
 * same rule ai_reserve applies per business) and expires credit lots past their date.
 */
export async function runAiMaintenance() {
  const { data, error } = await createServiceRoleClient().rpc("ai_maintenance");
  if (error) throw new Error(`ai_maintenance failed: ${error.message}`);
  return data as { stale_closed: number; units_expired: number };
}
