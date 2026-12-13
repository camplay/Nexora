"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { ACTION_PARAMS, AI_MODES, EDITABLE_FIELD, isRunnable } from "@/lib/ai-actions";
import { requireTenantRole } from "@/server/auth/tenant";
import { errorMessage } from "@/server/actions";
import { executeAction } from "@/server/ai/actions/execute";
import * as aiActions from "@/server/services/ai-actions";
import * as aiAssistant from "@/server/services/ai-assistant";
import * as aiInsights from "@/server/services/ai-insights";
import { parseInsightPeriod } from "@/lib/business-metrics";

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
    // Cards also show on the Command Center home and on customer and conversation pages.
    revalidatePath(`/app/${ctx.tenant.slug}`, "layout");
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

// ---------------------------------------------------------------- assistant and helpers

const FEATURE_SWITCHES = ["lead_response", "reply_draft", "insights", "briefing"] as const;

/** Owners and admins switch the automatic AI features on or off. */
export async function setFeatureAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const feature = z.enum(FEATURE_SWITCHES).parse(form.get("feature"));
    const on = str(form, "enabled") === "true";
    await aiAssistant.setFeature(ctx.tenant.id, feature, on);
    revalidatePath(`/app/${ctx.tenant.slug}/ai`, "layout");
    return { ok: true, message: on ? "Switched on." : "Switched off." };
  } catch (e) {
    return oops(e);
  }
}

export async function askAssistantAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string | null = null;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "viewer");
    const question = str(form, "question").trim();
    if (!question) return { error: "Type a question first.", fieldErrors: { question: "Type a question first." } };
    if (question.length > 2000) return { error: "Keep questions under 2,000 characters.", fieldErrors: { question: "Too long." } };
    const thread = z.uuid().safeParse(form.get("thread"));
    const click = z.uuid().safeParse(form.get("click"));
    const { threadId: id } = await aiAssistant.askAssistant(ctx, thread.success ? thread.data : null, question, click.success ? click.data : crypto.randomUUID());
    revalidatePath(`/app/${ctx.tenant.slug}/ai`, "layout");
    target = `/app/${ctx.tenant.slug}/ai/assistant?t=${id}`;
  } catch (e) {
    return oops(e);
  }
  redirect(target);
}

export async function deleteChatAction(_: ActionState, form: FormData): Promise<ActionState> {
  let slug = "";
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "viewer");
    slug = ctx.tenant.slug;
    await aiAssistant.deleteThread(ctx.tenant.id, z.uuid().parse(form.get("thread")));
    revalidatePath(`/app/${slug}/ai/assistant`);
  } catch (e) {
    return oops(e);
  }
  redirect(`/app/${slug}/ai/assistant`);
}

export type NextStepState = ActionState & { result?: aiAssistant.NextStep };

export async function nextStepAction(_: NextStepState, form: FormData): Promise<NextStepState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const contactId = z.uuid().parse(form.get("contactId"));
    const click = z.uuid().safeParse(form.get("click"));
    const result = await aiAssistant.suggestNextStep(ctx, contactId, click.success ? click.data : crypto.randomUUID());
    revalidatePath(`/app/${ctx.tenant.slug}/ai`, "layout");
    return { ok: true, result };
  } catch (e) {
    return oops(e);
  }
}

export type DraftState = ActionState & { draft?: aiAssistant.ReplyDraft };

export async function draftReplyAction(_: DraftState, form: FormData): Promise<DraftState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const conversationId = z.uuid().parse(form.get("conversationId"));
    const click = z.uuid().safeParse(form.get("click"));
    const draft = await aiAssistant.draftTextReply(ctx, conversationId, click.success ? click.data : crypto.randomUUID());
    return { ok: true, draft };
  } catch (e) {
    return oops(e);
  }
}

/** Writes insight cards or a full report for a period, then opens it. */
export async function writeReportAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string | null = null;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const days = parseInsightPeriod(str(form, "days"));
    const kind = z.enum(["insights", "report"]).parse(form.get("kind"));
    const click = z.uuid().safeParse(form.get("click"));
    const clickId = click.success ? click.data : crypto.randomUUID();
    const r = kind === "insights" ? await aiInsights.generateInsights(ctx, days, clickId) : await aiInsights.generateReport(ctx, days, clickId);
    revalidatePath(`/app/${ctx.tenant.slug}/ai`, "layout");
    target = `/app/${ctx.tenant.slug}/ai/insights/${r.id}`;
  } catch (e) {
    return oops(e);
  }
  redirect(target);
}

export async function deleteReportAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string | null = null;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    await aiInsights.deleteReport(ctx.tenant.id, z.uuid().parse(form.get("id")));
    revalidatePath(`/app/${ctx.tenant.slug}/ai`, "layout");
    target = `/app/${ctx.tenant.slug}/ai/insights`;
  } catch (e) {
    return oops(e);
  }
  redirect(target);
}

export type DayPlanState = ActionState & { plan?: aiInsights.DayPlan };

export async function planDayAction(_: DayPlanState, form: FormData): Promise<DayPlanState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const click = z.uuid().safeParse(form.get("click"));
    const plan = await aiInsights.planMyDay(ctx, click.success ? click.data : crypto.randomUUID());
    if (plan.proposed) revalidatePath(`/app/${ctx.tenant.slug}/ai`, "layout");
    return { ok: true, plan };
  } catch (e) {
    return oops(e);
  }
}
