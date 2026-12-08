"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { ACTION_PARAMS, AI_MODES, EDITABLE_FIELD, isRunnable } from "@/lib/ai-actions";
import { requireTenantRole } from "@/server/auth/tenant";
import { errorMessage } from "@/server/actions";
import { executeAction } from "@/server/ai/actions/execute";
import * as aiActions from "@/server/services/ai-actions";

const str = (form: FormData, key: string) => String(form.get(key) ?? "");

function oops(e: unknown): ActionState {
  unstable_rethrow(e);
  return { error: errorMessage(e) };
}

const RUN_REASONS: Record<string, string> = {
  ai_off: "AI is switched off, so it didn't run. It will stay approved until it expires.",
  ai_off_platform: "AI is paused by Nexora right now, so it didn't run.",
  business_inactive: "This account is suspended, so it didn't run.",
  action_off: "This action is switched off in AI settings, so it didn't run.",
  approver_lost_role: "You no longer have the role needed to run this.",
  not_available: "This action isn't available yet.",
  not_approved: "This was already handled.",
};

/** Approve (and run) or reject an AI action. The approver may edit the main text first. */
export async function decideActionAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const id = z.uuid().parse(form.get("id"));
    const approve = str(form, "decision") === "approve";
    const action = await aiActions.getAction(ctx.tenant.id, id);
    if (!action) return { error: "That action wasn't found." };

    let edited: Record<string, unknown> | null = null;
    const field = isRunnable(action.action_type) ? EDITABLE_FIELD[action.action_type] : undefined;
    if (approve && field && form.has("edited")) {
      const value = str(form, "edited").trim();
      if (!value) return { error: `${field.label} can't be empty.`, fieldErrors: { edited: "Required." } };
      if (value !== String(action.params[field.key] ?? "")) {
        edited = { ...action.params, [field.key]: value };
        const check = ACTION_PARAMS[action.action_type as keyof typeof ACTION_PARAMS].safeParse(edited);
        if (!check.success) return { error: `${field.label} is too long.`, fieldErrors: { edited: "Too long." } };
      }
    }

    const status = await aiActions.decideAction(id, approve, edited, approve ? null : str(form, "reason").trim() || null);
    revalidatePath(`/app/${ctx.tenant.slug}/ai`, "layout");
    if (status === "expired") return { error: "This expired before anyone approved it." };
    if (!approve) return { ok: true, message: "Dismissed." };
    if (action.action_type === "reply.draft") {
      // A draft runs nothing; approving it just marks it as used.
      await executeAction(id, { kind: "user", ctx });
      return { ok: true, message: "Draft kept. Copy it into the conversation to send it." };
    }
    const ran = await executeAction(id, { kind: "user", ctx });
    revalidatePath(`/app/${ctx.tenant.slug}`, "layout");
    if (ran.ok) return { ok: true, message: "Approved and done." };
    return { error: ran.error ? `Approved, but it failed: ${ran.error}` : (RUN_REASONS[ran.reason] ?? "Approved, but it couldn't run.") };
  } catch (e) {
    return oops(e);
  }
}

const modeSchema = z.enum(AI_MODES);

export async function setActionModeAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const type = z.string().min(3).max(60).parse(form.get("type"));
    const mode = modeSchema.parse(form.get("mode"));
    const rawLimit = str(form, "limit").trim();
    let limit: number | null = null;
    if (rawLimit) {
      const n = Number(rawLimit);
      if (!Number.isInteger(n) || n < 1 || n > 10000) return { error: "Enter a daily limit between 1 and 10,000.", fieldErrors: { limit: "1 to 10,000." } };
      limit = n;
    }
    await aiActions.setActionPolicy(ctx.tenant.id, type, mode, limit);
    revalidatePath(`/app/${ctx.tenant.slug}/ai`, "layout");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return oops(e);
  }
}

export async function setCeilingAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const mode = modeSchema.parse(form.get("mode"));
    await aiActions.setAutonomyCeiling(ctx.tenant.id, mode);
    revalidatePath(`/app/${ctx.tenant.slug}/ai`, "layout");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return oops(e);
  }
}
