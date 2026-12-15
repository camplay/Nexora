import "server-only";
import type { TenantContext } from "@/server/auth/tenant";
import { createUserClient } from "@/server/db/server";
import type { CustomField, CustomValues, FieldEntity, FieldKind } from "@/lib/custom-fields";
import { industryProfile, planIsEmpty, planStarter, type StarterPlan } from "@/lib/industries";

/**
 * Settings > Customize: the industry starter setup, the business's notes for AI and its
 * custom fields. Everything runs as the signed-in person, so RLS decides (admins change
 * setup; staff fill in field values on records they may edit).
 */

function fail(error: { message: string } | null) {
  if (!error) return;
  if (/up to 30 custom fields/.test(error.message)) throw new Error("You can have up to 30 custom fields here.");
  if (/custom_fields_tenant_id_entity_label_key|duplicate key/.test(error.message)) throw new Error("There's already a field with that name.");
  throw new Error(error.message);
}

export async function listCustomFields(tenantId: string, entity?: FieldEntity): Promise<CustomField[]> {
  const supabase = await createUserClient();
  let q = supabase.from("custom_fields").select("id, entity, label, kind, options, position").eq("tenant_id", tenantId);
  if (entity) q = q.eq("entity", entity);
  const { data, error } = await q.order("entity").order("position").order("label");
  fail(error);
  return (data ?? []) as CustomField[];
}

export async function addCustomField(tenantId: string, f: { entity: FieldEntity; label: string; kind: FieldKind; options: string[] }) {
  const supabase = await createUserClient();
  const { data: last } = await supabase.from("custom_fields").select("position").eq("tenant_id", tenantId).eq("entity", f.entity)
    .order("position", { ascending: false }).limit(1);
  const { error } = await supabase.from("custom_fields").insert({
    tenant_id: tenantId, entity: f.entity, label: f.label, kind: f.kind, options: f.kind === "choice" ? f.options : [],
    position: (last?.[0]?.position ?? 0) + 1,
  });
  fail(error);
}

export async function deleteCustomField(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("custom_fields").delete().eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That field wasn't found, or you can't remove it.");
}

/** Saves a customer's or lead's field values (already checked against the fields). */
export async function saveCustomValues(tenantId: string, entity: FieldEntity, id: string, values: CustomValues) {
  const supabase = await createUserClient();
  const table = entity === "contact" ? "contacts" : "leads";
  const { data, error } = await supabase.from(table).update({ custom: values }).eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That record wasn't found, or you can't edit it.");
}

export async function getCustomValues(tenantId: string, entity: FieldEntity, id: string): Promise<CustomValues> {
  const supabase = await createUserClient();
  const { data } = await supabase.from(entity === "contact" ? "contacts" : "leads").select("custom").eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  return ((data?.custom ?? {}) as CustomValues);
}

export async function setIndustry(tenantId: string, industry: string) {
  const supabase = await createUserClient();
  const { error, count } = await supabase.from("tenants").update({ industry }, { count: "exact" }).eq("id", tenantId);
  fail(error);
  if (!count) throw new Error("You don't have permission to do that.");
}

export async function getAiNotes(tenantId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("business_profiles").select("ai_notes").eq("tenant_id", tenantId).maybeSingle();
  return (data?.ai_notes as string | null) ?? null;
}

export async function saveAiNotes(tenantId: string, notes: string | null) {
  const supabase = await createUserClient();
  const { error, count } = await supabase.from("business_profiles").update({ ai_notes: notes }, { count: "exact" }).eq("tenant_id", tenantId);
  fail(error);
  if (!count) throw new Error("You don't have permission to do that.");
}

/** What the starter setup for the business's industry would add now (null: no industry chosen). */
export async function starterPlan(ctx: TenantContext): Promise<{ industry: string | null; plan: StarterPlan | null }> {
  const supabase = await createUserClient();
  const id = ctx.tenant.id;
  const { data: t } = await supabase.from("tenants").select("industry").eq("id", id).maybeSingle();
  const industry = (t?.industry as string | null) ?? null;
  const profile = industryProfile(industry);
  if (!profile) return { industry, plan: null };
  const [services, automations, fields, notes] = await Promise.all([
    supabase.from("services").select("name").eq("tenant_id", id).limit(500),
    supabase.from("automations").select("name").eq("tenant_id", id).limit(500),
    supabase.from("custom_fields").select("entity, label").eq("tenant_id", id),
    getAiNotes(id),
  ]);
  fail(services.error ?? automations.error ?? fields.error);
  const plan = planStarter(profile, {
    services: (services.data ?? []).map((s) => s.name as string),
    automations: (automations.data ?? []).map((a) => a.name as string),
    fields: (fields.data ?? []) as { entity: string; label: string }[],
    aiNotes: notes,
  });
  return { industry, plan };
}

/** Adds what the plan lists. Each part is its own insert; a part that fails stops with a message. */
export async function applyStarter(ctx: TenantContext) {
  const { plan } = await starterPlan(ctx);
  if (!plan || planIsEmpty(plan)) return { added: 0 };
  const supabase = await createUserClient();
  const id = ctx.tenant.id;
  let added = 0;
  if (plan.services.length) {
    const { data: last } = await supabase.from("services").select("position").eq("tenant_id", id).order("position", { ascending: false }).limit(1);
    const start = (last?.[0]?.position ?? 0) + 1;
    const { error } = await supabase.from("services").insert(plan.services.map((s, i) => ({
      tenant_id: id, name: s.name, description: s.description, duration_min: s.duration_min, price_cents: null, is_bookable: true, position: start + i,
    })));
    fail(error);
    added += plan.services.length;
  }
  if (plan.automations.length) {
    const { error } = await supabase.from("automations").insert(plan.automations.map((a) => ({
      tenant_id: id, name: a.name, trigger: a.trigger, filter: a.filter, steps: a.steps, enabled: false,
    })));
    fail(error);
    added += plan.automations.length;
  }
  for (const f of plan.fields) {
    await addCustomField(id, { entity: f.entity, label: f.label, kind: f.kind, options: f.options ?? [] });
    added += 1;
  }
  if (plan.aiNotes) {
    await saveAiNotes(id, plan.aiNotes);
    added += 1;
  }
  return { added };
}

/** Custom fields and their values for one customer and that customer's leads (contact page). */
export async function getContactFields(tenantId: string, contactId: string) {
  const fields = await listCustomFields(tenantId);
  if (!fields.length) return { contactFields: [], leadFields: [], contactValues: {} as CustomValues, leadValues: new Map<string, CustomValues>() };
  const supabase = await createUserClient();
  const [c, l] = await Promise.all([
    supabase.from("contacts").select("custom").eq("tenant_id", tenantId).eq("id", contactId).maybeSingle(),
    supabase.from("leads").select("id, custom").eq("tenant_id", tenantId).eq("contact_id", contactId).limit(200),
  ]);
  fail(c.error ?? l.error);
  return {
    contactFields: fields.filter((f) => f.entity === "contact"),
    leadFields: fields.filter((f) => f.entity === "lead"),
    contactValues: ((c.data?.custom ?? {}) as CustomValues),
    leadValues: new Map((l.data ?? []).map((r) => [r.id as string, (r.custom ?? {}) as CustomValues])),
  };
}
