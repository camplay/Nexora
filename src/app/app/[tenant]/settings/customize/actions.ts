"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { errorMessage } from "@/server/actions";
import { requireTenantRole } from "@/server/auth/tenant";
import { FIELD_ENTITIES, FIELD_KINDS, parseOptions, parseValues } from "@/lib/custom-fields";
import { INDUSTRIES } from "@/lib/options";
import {
  addCustomField, applyStarter, deleteCustomField, getCustomValues, listCustomFields, saveAiNotes, saveCustomValues, setIndustry,
} from "@/server/services/customize";

// The tenant always comes from the URL slug, checked against the caller's membership.
const slugOf = (form: FormData) => String(form.get("slug") ?? "");
const done = (slug: string) => revalidatePath(`/app/${slug}/settings/customize`);

export async function setIndustryAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "admin", { write: true });
    const industry = z.enum(INDUSTRIES).safeParse(form.get("industry"));
    if (!industry.success) return { error: "Pick your industry from the list." };
    await setIndustry(ctx.tenant.id, industry.data);
    done(ctx.tenant.slug);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function applyStarterAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "admin", { write: true });
    const { added } = await applyStarter(ctx);
    revalidatePath(`/app/${ctx.tenant.slug}`, "layout");
    return { ok: true, message: added ? "Added. Automations start switched off; turn on the ones you want under Automations." : "Everything in the starter setup is already there." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function saveAiNotesAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "admin", { write: true });
    const notes = String(form.get("ai_notes") ?? "").trim();
    if (notes.length > 2000) return { fieldErrors: { ai_notes: "Keep it under 2,000 characters." } };
    await saveAiNotes(ctx.tenant.id, notes || null);
    done(ctx.tenant.slug);
    return { ok: true, message: "Saved. AI uses these from its next request." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

const fieldSchema = z.object({
  entity: z.enum(FIELD_ENTITIES),
  label: z.string().trim().min(1, "Give the field a name.").max(60, "Keep the name under 60 characters."),
  kind: z.enum(FIELD_KINDS),
});

export async function addFieldAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "admin", { write: true });
    const parsed = fieldSchema.safeParse({ entity: form.get("entity"), label: form.get("label"), kind: form.get("kind") });
    if (!parsed.success) return { fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
    const options = parsed.data.kind === "choice" ? parseOptions(String(form.get("options") ?? "")) : [];
    if (parsed.data.kind === "choice" && options.length < 2) return { fieldErrors: { options: "Add at least two choices, one per line." } };
    await addCustomField(ctx.tenant.id, { ...parsed.data, options });
    done(ctx.tenant.slug);
    return { ok: true, message: `Added "${parsed.data.label}".` };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function deleteFieldAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "admin", { write: true });
    await deleteCustomField(ctx.tenant.id, z.uuid().parse(form.get("id")));
    done(ctx.tenant.slug);
    return { ok: true };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

/** Fills in a customer's or lead's custom fields. Staff and up, like any other edit to the record. */
export async function saveFieldValuesAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "staff", { write: true });
    const entity = z.enum(FIELD_ENTITIES).parse(form.get("entity"));
    const id = z.uuid().parse(form.get("id"));
    const [fields, current] = await Promise.all([listCustomFields(ctx.tenant.id, entity), getCustomValues(ctx.tenant.id, entity, id)]);
    const values = parseValues(fields, (n) => (form.get(n) as string | null), current);
    // Values for fields that were removed are dropped when the record is next saved.
    const known = new Set(fields.map((f) => f.id));
    for (const k of Object.keys(values)) if (!known.has(k)) delete values[k];
    await saveCustomValues(ctx.tenant.id, entity, id, values);
    revalidatePath(`/app/${ctx.tenant.slug}/${entity === "contact" ? "contacts" : "leads"}`, "layout");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
