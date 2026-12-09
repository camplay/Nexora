import "server-only";
import { createUserClient } from "@/server/db/server";
import { buildDemoPayload } from "@/server/demo/data";
import { friendlyDbError } from "@/server/services/invitations";
import { listSites, revalidateSite } from "@/server/services/sites";
import { MEDIA_BUCKET } from "@/lib/media";

/**
 * The demo business on /admin/demo. Loading, resetting and removing happen in the database
 * (admin_demo_load / admin_demo_remove), which only lets a platform admin with two-step
 * sign-in in, and only ever touches the business flagged is_demo.
 */

export type DemoStatus = {
  tenant: { id: string; name: string; slug: string; created_at: string } | null;
  site: { id: string; slug: string; status: string } | null;
  counts: { contacts: number; leads: number; appointments: number; conversations: number; automations: number; approvals: number };
};

export async function getDemoStatus(): Promise<DemoStatus> {
  const supabase = await createUserClient();
  const { data: tenant, error } = await supabase.from("tenants").select("id, name, slug, created_at").eq("is_demo", true).maybeSingle();
  if (error) throw new Error(friendlyDbError(error.message));
  const empty = { contacts: 0, leads: 0, appointments: 0, conversations: 0, automations: 0, approvals: 0 };
  if (!tenant) return { tenant: null, site: null, counts: empty };

  const count = async (table: string, status?: string) => {
    let q = supabase.from(table).select("*", { count: "exact", head: true }).eq("tenant_id", tenant.id);
    if (status) q = q.eq("status", status);
    const { count: n } = await q;
    return n ?? 0;
  };
  const [site, contacts, leads, appointments, conversations, automations, approvals] = await Promise.all([
    supabase.from("sites").select("id, slug, status").eq("tenant_id", tenant.id).order("created_at").limit(1).maybeSingle(),
    count("contacts"),
    count("leads"),
    count("appointments"),
    count("conversations"),
    count("automations"),
    count("ai_actions", "proposed"),
  ]);
  return { tenant, site: site.data ?? null, counts: { contacts, leads, appointments, conversations, automations, approvals } };
}

/** Photos uploaded to the demo business while showing it off. Best effort. */
async function removeDemoMedia(tenantId: string) {
  try {
    const supabase = await createUserClient();
    const { data } = await supabase.storage.from(MEDIA_BUCKET).list(tenantId, { limit: 1000 });
    const paths = (data ?? []).filter((f) => f.id).map((f) => `${tenantId}/${f.name}`);
    if (paths.length) await supabase.storage.from(MEDIA_BUCKET).remove(paths);
  } catch {
    // Leftover files only cost storage; they are never shown anywhere.
  }
}

/** Runs a demo change, then clears cached copies of the old and new demo websites. */
async function withSiteRefresh<T>(run: () => Promise<T>) {
  const before = await getDemoStatus();
  const oldSites = before.tenant ? await listSites(before.tenant.id) : [];
  if (before.tenant) await removeDemoMedia(before.tenant.id);
  const result = await run();
  const after = await getDemoStatus();
  const newSites = after.tenant ? await listSites(after.tenant.id) : [];
  for (const s of [...oldSites, ...newSites]) await revalidateSite(s);
  return result;
}

/** Loads the demo business, replacing any earlier one. Returns its slug. */
export async function loadDemo() {
  return withSiteRefresh(async () => {
    const supabase = await createUserClient();
    const payload = buildDemoPayload();
    const { error } = await supabase.rpc("admin_demo_load", { p_data: payload });
    if (error) throw new Error(friendlyDbError(error.message));
    return payload.tenant.slug;
  });
}

export async function removeDemo() {
  return withSiteRefresh(async () => {
    const supabase = await createUserClient();
    const { data, error } = await supabase.rpc("admin_demo_remove");
    if (error) throw new Error(friendlyDbError(error.message));
    return Boolean(data);
  });
}
