"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { requireTenantRole, type TenantContext } from "@/server/auth/tenant";
import { errorMessage } from "@/server/actions";
import { recordAuditEvent } from "@/server/services/tenants";
import * as automations from "@/server/services/automations";
import { automationSchema, cleanFilter, RECIPES } from "@/lib/automations";

// The tenant always comes from the URL slug, checked against the caller's membership; owners
// and admins build automations, staff may stop a waiting run. RLS checks all of it again.

const str = (form: FormData, key: string) => String(form.get(key) ?? "");
const base = (ctx: TenantContext) => `/app/${ctx.tenant.slug}/automations`;

async function audit(ctx: TenantContext, action: string, id: string) {
  if (!ctx.impersonationId) return;
  await recordAuditEvent({ tenantId: ctx.tenant.id, action, targetType: "automation", targetId: id, impersonationId: ctx.impersonationId });
}

function parseInput(form: FormData) {
  let raw: unknown;
  try {
    raw = JSON.parse(str(form, "automation"));
  } catch {
    return { ok: false as const, error: "The automation couldn't be read. Reload and try again." };
  }
  const parsed = automationSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue.path[0] === "steps" && typeof issue.path[1] === "number" ? `Step ${issue.path[1] + 1}: ` : "";
    return { ok: false as const, error: `${where}${issue.message}` };
  }
  return { ok: true as const, input: { ...parsed.data, filter: cleanFilter(parsed.data.trigger, parsed.data.filter) } };
}

export async function saveAutomationAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string | null = null;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const r = parseInput(form);
    if (!r.ok) return { error: r.error };
    const id = z.uuid().safeParse(form.get("id"));
    if (id.success) {
      await automations.updateAutomation(ctx.tenant.id, id.data, r.input);
      await audit(ctx, "automation.updated", id.data);
      revalidatePath(base(ctx), "layout");
      return { ok: true, message: "Saved." };
    }
    const newId = await automations.createAutomation(ctx.tenant.id, r.input);
    await audit(ctx, "automation.created", newId);
    target = `${base(ctx)}/${newId}?created=1`;
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(target);
}

export async function addRecipeAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const recipe = RECIPES.find((r) => r.key === str(form, "recipe"));
    if (!recipe) return { error: "That recipe wasn't found." };
    const input = automationSchema.parse(recipe.input);
    const id = await automations.createAutomation(ctx.tenant.id, { ...input, filter: cleanFilter(input.trigger, input.filter) });
    await audit(ctx, "automation.created", id);
    target = `${base(ctx)}/${id}?created=1`;
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(target);
}

export async function setEnabledAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const id = z.uuid().parse(form.get("id"));
    const enabled = form.get("enabled") === "true";
    await automations.setEnabled(ctx.tenant.id, id, enabled);
    await audit(ctx, enabled ? "automation.enabled" : "automation.disabled", id);
    revalidatePath(base(ctx), "layout");
    return { ok: true, message: enabled ? "Turned on. It runs for new events from now on." : "Turned off. Runs that were waiting will stop." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function deleteAutomationAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const id = z.uuid().parse(form.get("id"));
    await automations.deleteAutomation(ctx.tenant.id, id);
    await recordAuditEvent({ tenantId: ctx.tenant.id, action: "automation.deleted", targetType: "automation", targetId: id, impersonationId: ctx.impersonationId ?? undefined });
    target = base(ctx);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(target);
}

export async function stopRunAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    await automations.stopRun(ctx.tenant.id, z.uuid().parse(form.get("runId")));
    revalidatePath(base(ctx), "layout");
    return { ok: true, message: "Stopped." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
