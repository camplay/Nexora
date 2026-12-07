/**
 * DEMO DATA — for design review and local development only.
 *
 * Nothing under src/lib/demo is ever shown in production:
 * - it is disabled when VERCEL_ENV === "production", and
 * - it can be switched off anywhere with NEXORA_DEMO_DATA=off.
 *
 * When Phase 1 wires Supabase, delete this folder and the `isDemoEnabled()`
 * branches in the routes that import it.
 */
export function isDemoEnabled() {
  if (process.env.NEXORA_DEMO_DATA === "off") return false;
  return process.env.VERCEL_ENV !== "production";
}

export { demoWorkspace, demoUser, DEMO_TENANT_SLUG } from "./workspace";
export { demoOverview } from "./overview";
