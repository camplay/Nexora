import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv, serverEnv } from "@/env";

/**
 * Service-role client. BYPASSES Row Level Security.
 *
 * Only for webhooks, background jobs and auth-admin calls that have no signed-in user.
 * Every caller must scope its queries to an explicit tenantId it has already verified.
 * Never import this from a page or component (enforced by eslint no-restricted-imports).
 */
export function createServiceRoleClient() {
  const key = serverEnv().SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured");
  return createClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
