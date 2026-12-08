"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { requireTenantRole, type TenantContext } from "@/server/auth/tenant";
import { errorMessage, fieldErrors } from "@/server/actions";
import { recordAuditEvent } from "@/server/services/tenants";
import * as crm from "@/server/services/crm";
import { contactSchema, dateInZoneToIso, leadSchema, NOTE_TYPES, STAGE_KINDS } from "@/lib/crm";

// The tenant always comes from the URL slug, checked against the caller's membership.
// Ids from the form are only used together with that tenant, and RLS checks them again.

const str = (form: FormData, key: string) => String(form.get(key) ?? "");
const id = (form: FormData, key: string) => {
  const r = z.uuid().safeParse(form.get(key));
  return r.success ? r.data : null;
};
const optionalId = (form: FormData, key: string) => (str(form, key) ? id(form, key) : null);

async function audit(ctx: TenantContext, action: string, targetType: string, targetId: string) {
  if (!ctx.impersonationId) return;
  await recordAuditEvent({ tenantId: ctx.tenant.id, action, targetType, targetId, impersonationId: ctx.impersonationId });
}

/** Lets Next.js handle its own redirects (like an expired sign-in); turns other errors into a message. */
function oops(e: unknown): ActionState {
  unstable_rethrow(e);
  return { error: errorMessage(e) };
}

const contactsPath = (ctx: TenantContext) => `/app/${ctx.tenant.slug}/contacts`;
const leadsPath = (ctx: TenantContext) => `/app/${ctx.tenant.slug}/leads`;

function refresh(ctx: TenantContext, contactId?: string | null) {
  revalidatePath(contactsPath(ctx));
  revalidatePath(leadsPath(ctx));
  if (contactId) revalidatePath(`${contactsPath(ctx)}/${contactId}`);
}

function contactFromForm(form: FormData) {
  return contactSchema.safeParse({
    name: str(form, "name"),
    email: str(form, "email"),
    phone: str(form, "phone"),
    address: str(form, "address"),
    source: str(form, "source") || "manual",
    tags: str(form, "tags"),
  });
}

function leadFromForm(form: FormData) {
  return leadSchema.safeParse({ title: str(form, "title"), service: str(form, "service"), value: str(form, "value") });
}

// ---------------------------------------------------------------- contacts

export async function createContactAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const contact = contactFromForm(form);
    if (!contact.success) return fieldErrors(contact.error);
    const withLead = form.get("withLead") === "on";
    const lead = withLead ? leadFromForm(form) : null;
    if (lead && !lead.success) return fieldErrors(lead.error);
    const contactId = await crm.createContact(ctx.tenant.id, contact.data);
    await audit(ctx, "contact.created", "contact", contactId);
    if (lead?.success) {
      const leadId = await crm.createLead(ctx.tenant.id, contactId, lead.data);
      await audit(ctx, "lead.created", "lead", leadId);
    }
    refresh(ctx);
    target = `${contactsPath(ctx)}/${contactId}`;
  } catch (e) {
    return oops(e);
  }
  redirect(target);
}

export async function updateContactAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const contactId = id(form, "contactId");
    if (!contactId) return { error: "That contact wasn't found." };
    const contact = contactFromForm(form);
    if (!contact.success) return fieldErrors(contact.error);
    await crm.updateContact(ctx.tenant.id, contactId, contact.data);
    await audit(ctx, "contact.updated", "contact", contactId);
    refresh(ctx, contactId);
    return { ok: true, message: "Contact saved." };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteContactAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const contactId = id(form, "contactId");
    if (!contactId) return { error: "That contact wasn't found." };
    await crm.deleteContact(ctx.tenant.id, contactId);
    await audit(ctx, "contact.deleted", "contact", contactId);
    refresh(ctx);
    target = contactsPath(ctx);
  } catch (e) {
    return oops(e);
  }
  redirect(target);
}

// ---------------------------------------------------------------- leads

export async function createLeadAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const contactId = id(form, "contactId");
    if (!contactId) return { error: "That contact wasn't found." };
    const lead = leadFromForm(form);
    if (!lead.success) return fieldErrors(lead.error);
    const leadId = await crm.createLead(ctx.tenant.id, contactId, {
      ...lead.data,
      stageId: optionalId(form, "stageId"),
      assignedTo: optionalId(form, "assignedTo"),
    });
    await audit(ctx, "lead.created", "lead", leadId);
    refresh(ctx, contactId);
    return { ok: true, message: "Lead added to your pipeline." };
  } catch (e) {
    return oops(e);
  }
}

export async function updateLeadAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const leadId = id(form, "leadId");
    if (!leadId) return { error: "That lead wasn't found." };
    const lead = leadFromForm(form);
    if (!lead.success) return fieldErrors(lead.error);
    await crm.updateLead(ctx.tenant.id, leadId, { ...lead.data, assignedTo: optionalId(form, "assignedTo") });
    const stageId = optionalId(form, "stageId");
    if (stageId && stageId !== str(form, "currentStageId")) await crm.moveLead(ctx.tenant.id, leadId, stageId);
    await audit(ctx, "lead.updated", "lead", leadId);
    refresh(ctx, id(form, "contactId"));
    return { ok: true, message: "Lead saved." };
  } catch (e) {
    return oops(e);
  }
}

/** Called by the pipeline board (drag and drop, or the "Move to" menu). */
export async function moveLeadAction(input: { slug: string; leadId: string; stageId: string; beforeId?: string | null; afterId?: string | null }): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(input.slug, "staff", { write: true });
    const ids = z
      .object({ leadId: z.uuid(), stageId: z.uuid(), beforeId: z.uuid().nullish(), afterId: z.uuid().nullish() })
      .safeParse(input);
    if (!ids.success) return { error: "That lead wasn't found." };
    await crm.moveLead(ctx.tenant.id, ids.data.leadId, ids.data.stageId, ids.data.beforeId, ids.data.afterId);
    await audit(ctx, "lead.moved", "lead", ids.data.leadId);
    refresh(ctx);
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteLeadAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const leadId = id(form, "leadId");
    if (!leadId) return { error: "That lead wasn't found." };
    const contactId = await crm.deleteLead(ctx.tenant.id, leadId);
    await audit(ctx, "lead.deleted", "lead", leadId);
    refresh(ctx, contactId);
    return { ok: true, message: "Lead deleted." };
  } catch (e) {
    return oops(e);
  }
}

// ---------------------------------------------------------------- stages

export async function addStageAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const parsed = z
      .object({ pipelineId: z.uuid(), name: z.string().trim().min(1, "Name the stage.").max(60), kind: z.enum(STAGE_KINDS) })
      .safeParse({ pipelineId: form.get("pipelineId"), name: form.get("name"), kind: form.get("kind") || "open" });
    if (!parsed.success) return fieldErrors(parsed.error);
    await crm.addStage(ctx.tenant.id, parsed.data.pipelineId, parsed.data.name, parsed.data.kind);
    await audit(ctx, "pipeline.stage_added", "pipeline", parsed.data.pipelineId);
    refresh(ctx);
    return { ok: true, message: "Stage added." };
  } catch (e) {
    return oops(e);
  }
}

export async function updateStageAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const parsed = z
      .object({ stageId: z.uuid(), name: z.string().trim().min(1, "Name the stage.").max(60), kind: z.enum(STAGE_KINDS) })
      .safeParse({ stageId: form.get("stageId"), name: form.get("name"), kind: form.get("kind") });
    if (!parsed.success) return fieldErrors(parsed.error);
    await crm.updateStage(ctx.tenant.id, parsed.data.stageId, parsed.data.name, parsed.data.kind);
    await audit(ctx, "pipeline.stage_updated", "stage", parsed.data.stageId);
    refresh(ctx);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return oops(e);
  }
}

export async function moveStageAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const stageId = id(form, "stageId");
    const dir = str(form, "direction");
    if (!stageId || (dir !== "up" && dir !== "down")) return { error: "That stage wasn't found." };
    await crm.moveStage(ctx.tenant.id, stageId, dir);
    refresh(ctx);
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteStageAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const stageId = id(form, "stageId");
    if (!stageId) return { error: "That stage wasn't found." };
    await crm.deleteStage(ctx.tenant.id, stageId);
    await audit(ctx, "pipeline.stage_deleted", "stage", stageId);
    refresh(ctx);
    return { ok: true, message: "Stage deleted." };
  } catch (e) {
    return oops(e);
  }
}

// ---------------------------------------------------------------- timeline

export async function addNoteAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const parsed = z
      .object({ contactId: z.uuid(), type: z.enum(NOTE_TYPES), body: z.string().trim().min(1, "Write something first.").max(5000) })
      .safeParse({ contactId: form.get("contactId"), type: form.get("type") || "note", body: form.get("body") });
    if (!parsed.success) return fieldErrors(parsed.error);
    await crm.addNote(ctx.tenant.id, parsed.data.contactId, parsed.data.type, parsed.data.body, optionalId(form, "leadId"));
    refresh(ctx, parsed.data.contactId);
    return { ok: true, message: "Added to the timeline." };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteActivityAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const activityId = id(form, "activityId");
    if (!activityId) return { error: "That entry wasn't found." };
    await crm.deleteActivity(ctx.tenant.id, activityId);
    refresh(ctx, id(form, "contactId"));
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

// ---------------------------------------------------------------- tasks

export async function createTaskAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const title = z.string().trim().min(1, "Describe the follow-up.").max(200).safeParse(form.get("title"));
    if (!title.success) return fieldErrors(title.error);
    const due = str(form, "due");
    const dueAt = due ? dateInZoneToIso(due, ctx.tenant.timezone) : null;
    if (due && !dueAt) return { error: "Check the highlighted fields.", fieldErrors: { due: "Pick a date." } };
    const contactId = optionalId(form, "contactId");
    await crm.createTask(ctx.tenant.id, {
      title: title.data,
      dueAt,
      contactId,
      leadId: optionalId(form, "leadId"),
      assignedTo: optionalId(form, "assignedTo"),
    });
    refresh(ctx, contactId);
    return { ok: true, message: "Follow-up added." };
  } catch (e) {
    return oops(e);
  }
}

export async function toggleTaskAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const taskId = id(form, "taskId");
    if (!taskId) return { error: "That task wasn't found." };
    const contactId = await crm.setTaskDone(ctx.tenant.id, taskId, form.get("done") === "true");
    refresh(ctx, contactId);
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteTaskAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const taskId = id(form, "taskId");
    if (!taskId) return { error: "That task wasn't found." };
    const contactId = await crm.deleteTask(ctx.tenant.id, taskId);
    refresh(ctx, contactId);
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}
