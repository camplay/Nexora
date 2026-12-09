"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { campaignSchema, linkSchema, settingsSchema, spendSchema, STATUSES } from "@/lib/marketing/campaigns";
import { requireTenantRole, type TenantContext } from "@/server/auth/tenant";
import { errorMessage, fieldErrors } from "@/server/actions";
import { recordAuditEvent } from "@/server/services/tenants";
import * as marketing from "@/server/services/marketing";

// The tenant always comes from the URL slug, checked against the caller's membership. Staff
// run campaigns and links; owners and admins enter spend, change settings and delete
// campaigns. RLS checks all of it again in the database, which also audits spend and status.

const str = (form: FormData, key: string) => String(form.get(key) ?? "");
const id = (form: FormData, key: string) => {
  const r = z.uuid().safeParse(form.get(key));
  return r.success ? r.data : null;
};
const base = (ctx: TenantContext) => `/app/${ctx.tenant.slug}/marketing`;

function oops(e: unknown): ActionState {
  unstable_rethrow(e);
  return { error: errorMessage(e) };
}

async function audit(ctx: TenantContext, action: string, targetType: string, targetId: string) {
  if (!ctx.impersonationId) return;
  await recordAuditEvent({ tenantId: ctx.tenant.id, action, targetType, targetId, impersonationId: ctx.impersonationId });
}

function campaignFromForm(form: FormData) {
  return campaignSchema.safeParse({
    name: str(form, "name"),
    slug: str(form, "slug") || str(form, "name"),
    goal: str(form, "goal"),
    channel: str(form, "channel"),
    status: str(form, "status") || "draft",
    startsOn: str(form, "startsOn"),
    endsOn: str(form, "endsOn"),
    budget: str(form, "budget"),
    notes: str(form, "notes"),
  });
}

export async function saveCampaignAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(str(form, "slug_tenant"), "staff", { write: true });
    const parsed = campaignFromForm(form);
    if (!parsed.success) return fieldErrors(parsed.error);
    const campaignId = id(form, "id");
    if (campaignId) {
      await marketing.updateCampaign(ctx.tenant.id, campaignId, parsed.data);
      await audit(ctx, "campaign.updated", "campaign", campaignId);
      revalidatePath(base(ctx), "layout");
      return { ok: true, message: "Saved." };
    }
    const newId = await marketing.createCampaign(ctx.tenant.id, parsed.data);
    await audit(ctx, "campaign.created", "campaign", newId);
    revalidatePath(base(ctx), "layout");
    target = `${base(ctx)}/campaigns/${newId}`;
  } catch (e) {
    return oops(e);
  }
  redirect(target);
}

export async function setCampaignStatusAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug_tenant"), "staff", { write: true });
    const campaignId = id(form, "id");
    const status = z.enum(STATUSES).safeParse(form.get("status"));
    if (!campaignId || !status.success) return { error: "That change couldn't be read. Reload and try again." };
    await marketing.setCampaignStatus(ctx.tenant.id, campaignId, status.data);
    revalidatePath(base(ctx), "layout");
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteCampaignAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(str(form, "slug_tenant"), "admin", { write: true });
    const campaignId = id(form, "id");
    if (!campaignId) return { error: "That campaign wasn't found." };
    await marketing.deleteCampaign(ctx.tenant.id, campaignId);
    revalidatePath(base(ctx), "layout");
    target = `${base(ctx)}/campaigns`;
  } catch (e) {
    return oops(e);
  }
  redirect(target);
}

export async function addLinkAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug_tenant"), "staff", { write: true });
    const campaignId = id(form, "campaignId");
    if (!campaignId) return { error: "That campaign wasn't found." };
    const parsed = linkSchema.safeParse({
      label: str(form, "label"), destination: str(form, "destination"), source: str(form, "source"),
      medium: str(form, "medium"), content: str(form, "content"), term: str(form, "term"),
    });
    if (!parsed.success) return fieldErrors(parsed.error);
    await marketing.addLink(ctx.tenant.id, campaignId, parsed.data);
    revalidatePath(`${base(ctx)}/campaigns/${campaignId}`);
    return { ok: true, message: "Link added." };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteLinkAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug_tenant"), "staff", { write: true });
    const linkId = id(form, "id");
    if (!linkId) return { error: "That link wasn't found." };
    await marketing.deleteLink(ctx.tenant.id, linkId);
    revalidatePath(base(ctx), "layout");
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

export async function addSpendAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug_tenant"), "admin", { write: true });
    const parsed = spendSchema.safeParse({ month: str(form, "month"), channel: str(form, "channel"), amount: str(form, "amount"), note: str(form, "note") });
    if (!parsed.success) return fieldErrors(parsed.error);
    const campaignId = str(form, "campaignId") ? id(form, "campaignId") : null;
    await marketing.addSpend(ctx.tenant.id, campaignId, parsed.data);
    revalidatePath(base(ctx), "layout");
    return { ok: true, message: "Spend added." };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteSpendAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug_tenant"), "admin", { write: true });
    const spendId = id(form, "id");
    if (!spendId) return { error: "That entry wasn't found." };
    await marketing.deleteSpend(ctx.tenant.id, spendId);
    revalidatePath(base(ctx), "layout");
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

export async function saveSettingsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug_tenant"), "admin", { write: true });
    const parsed = settingsSchema.safeParse({ windowDays: str(form, "windowDays"), model: str(form, "model") });
    if (!parsed.success) return fieldErrors(parsed.error);
    await marketing.saveSettings(ctx.tenant.id, parsed.data);
    await audit(ctx, "marketing.settings_changed", "marketing_settings", ctx.tenant.id);
    revalidatePath(base(ctx), "layout");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return oops(e);
  }
}

export async function creditLeadAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug_tenant"), "staff", { write: true });
    const campaignId = id(form, "campaignId");
    const lead = z.object({ leadId: z.uuid(), contactId: z.uuid() }).safeParse(JSON.parse(str(form, "lead") || "{}"));
    if (!campaignId || !lead.success) return { error: "Pick a lead." };
    const campaign = await marketing.getCampaign(ctx.tenant.id, campaignId);
    if (!campaign) return { error: "That campaign wasn't found." };
    const channel = campaign.channel === "mixed" ? "other" : campaign.channel;
    await marketing.addManualTouch(ctx.tenant.id, { ...lead.data, campaignId, channel });
    revalidatePath(base(ctx), "layout");
    return { ok: true, message: "Lead credited to this campaign." };
  } catch (e) {
    return oops(e);
  }
}
