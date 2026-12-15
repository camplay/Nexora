"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { requirePlatformAdmin } from "@/server/auth/session";
import { IMPERSONATION_COOKIE } from "@/server/auth/tenant";
import { errorMessage, fieldErrors, formToObject } from "@/server/actions";
import * as aiAdmin from "@/server/services/ai-admin";
import { createInvitation } from "@/server/services/invitations";
import { revalidateTenantSites } from "@/server/services/sites";
import { deleteTenantMedia } from "@/server/integrations/tenant-cleanup";
import { disconnectDomain, vercelDomainsConfigured } from "@/server/services/vercel-domains";
import { revalidateTag } from "next/cache";
import { siteKeyTag, siteTag, sitesDomain } from "@/site-engine/data";
import {
  createTenant,
  deleteTenant,
  getTenantById,
  setTenantStatus,
  startImpersonation,
  updateBusinessProfile,
  updateTenantBasics,
} from "@/server/services/tenants";
import { blanksToNull, businessProfileSchema, createTenantSchema, impersonationSchema, inviteSchema, tenantStatusSchema } from "@/lib/validation";

export async function createTenantAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const parsed = createTenantSchema.safeParse(formToObject(form, ["name", "slug", "industry", "timezone", "ownerEmail"]));
  if (!parsed.success) return fieldErrors(parsed.error);
  let tenantId: string;
  let link: string | undefined;
  try {
    const t = await createTenant({ ...parsed.data, industry: parsed.data.industry || undefined });
    tenantId = t.id;
    if (parsed.data.ownerEmail) {
      link = (await createInvitation(t.id, parsed.data.ownerEmail, "owner")).link;
    }
  } catch (e) {
    return { error: errorMessage(e) };
  }
  revalidatePath("/admin");
  // The invite link is returned to the form, never put in a URL, so the token stays out of
  // browser history and request logs.
  if (link) return { ok: true, message: "Business created. Send the owner this invitation link:", link, tenantId };
  redirect(`/admin/tenants/${tenantId}`);
}

const basicsSchema = z.object({
  tenantId: z.uuid(),
  name: z.string().trim().min(1, "Enter the business name.").max(120),
  industry: z.string().trim().max(60).optional(),
  timezone: z.string().trim().min(1),
});

export async function updateTenantAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const basics = basicsSchema.safeParse(formToObject(form, ["tenantId", "name", "industry", "timezone"]));
  if (!basics.success) return fieldErrors(basics.error);
  const profile = businessProfileSchema.safeParse(
    formToObject(form, ["legal_name", "phone", "email", "website_url", "address_line1", "address_line2", "city", "region", "postal_code"]),
  );
  if (!profile.success) return fieldErrors(profile.error);
  try {
    await updateTenantBasics(basics.data.tenantId, {
      name: basics.data.name,
      industry: basics.data.industry || null,
      timezone: basics.data.timezone,
    });
    await updateBusinessProfile(basics.data.tenantId, blanksToNull(profile.data));
    // Websites show the business name and contact details, so refresh their cached copies.
    await revalidateTenantSites(basics.data.tenantId);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  revalidatePath(`/admin/tenants/${basics.data.tenantId}`);
  return { ok: true, message: "Saved." };
}

export async function setTenantStatusAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const parsed = tenantStatusSchema.safeParse(formToObject(form, ["tenantId", "status", "reason"]));
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    await setTenantStatus(parsed.data.tenantId, parsed.data.status, parsed.data.reason);
    // A suspended or cancelled business's website goes offline straight away.
    await revalidateTenantSites(parsed.data.tenantId);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  revalidatePath(`/admin/tenants/${parsed.data.tenantId}`);
  revalidatePath("/admin");
  const verb = parsed.data.status === "active" ? "reactivated" : parsed.data.status;
  return { ok: true, message: `Business ${verb}.` };
}

export async function deleteTenantAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const tenantId = z.uuid().safeParse(form.get("tenantId"));
  if (!tenantId.success) return { error: "That business wasn't found." };
  const tenant = await getTenantById(tenantId.data);
  if (!tenant) return { error: "That business wasn't found." };
  const confirm = String(form.get("confirmSlug") ?? "").trim().toLowerCase();
  if (confirm !== tenant.slug) {
    return { error: "Type the business's address exactly to confirm.", fieldErrors: { confirmSlug: `Type ${tenant.slug} to confirm.` } };
  }
  let gone;
  try {
    gone = await deleteTenant(tenant.id, confirm);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  // The business is gone; the rest is clean-up. Anything that fails is listed for doing by hand.
  const leftovers: string[] = [];
  const sd = sitesDomain();
  for (const s of gone.sites) {
    revalidateTag(siteTag(s.id), { expire: 0 });
    for (const k of [s.slug, ...(sd ? [`${s.slug}.${sd}`] : [])]) revalidateTag(siteKeyTag(k), { expire: 0 });
  }
  for (const host of gone.hostnames) {
    revalidateTag(siteKeyTag(host), { expire: 0 });
    if (!vercelDomainsConfigured()) { leftovers.push(`domain ${host} in Vercel`); continue; }
    try { await disconnectDomain(host); } catch { leftovers.push(`domain ${host} in Vercel`); }
  }
  try { await deleteTenantMedia(gone.id); } catch { leftovers.push("uploaded images in Supabase Storage (site-media/" + gone.id + ")"); }
  revalidatePath("/admin");
  revalidatePath("/admin/tenants");
  const q = new URLSearchParams({ deleted: gone.name });
  if (leftovers.length) q.set("leftover", leftovers.join("; "));
  redirect(`/admin/tenants?${q}`);
}

export async function inviteMemberAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const tenantId = z.uuid().safeParse(form.get("tenantId"));
  const parsed = inviteSchema.safeParse(formToObject(form, ["email", "role"]));
  if (!tenantId.success) return { error: "Unknown business." };
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    const { link } = await createInvitation(tenantId.data, parsed.data.email, parsed.data.role);
    revalidatePath(`/admin/tenants/${tenantId.data}`);
    return { ok: true, message: `Invitation created for ${parsed.data.email}. Send them this link:`, link };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function startImpersonationAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const parsed = impersonationSchema.safeParse(formToObject(form, ["tenantId", "reason"]));
  if (!parsed.success) return fieldErrors(parsed.error);
  let slug: string;
  try {
    const tenant = await getTenantById(parsed.data.tenantId);
    if (!tenant) return { error: "Unknown business." };
    const imp = await startImpersonation(tenant.id, parsed.data.reason);
    (await cookies()).set(IMPERSONATION_COOKIE, imp.id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: new Date(imp.expires_at),
    });
    slug = tenant.slug;
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(`/app/${slug}`);
}

// ---------------------------------------------------------------- AI credits
const aiPeriodSchema = z.object({ tenantId: z.uuid(), plan: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/, "Pick a plan.") });

/** Gives a business a one-month AI allowance on a plan (manual until Stripe billing exists). */
export async function startAiPeriodAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const parsed = aiPeriodSchema.safeParse(formToObject(form, ["tenantId", "plan"]));
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    await aiAdmin.startManualPeriod(parsed.data.tenantId, parsed.data.plan);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  revalidatePath(`/admin/tenants/${parsed.data.tenantId}`);
  return { ok: true, message: "New monthly allowance started." };
}

const aiAdjustSchema = z.object({
  tenantId: z.uuid(),
  credits: z.coerce.number({ error: "Enter a number of credits." }).refine((n) => n !== 0 && Math.abs(n) <= 100000, "Between -100,000 and 100,000, not 0."),
  reason: z.string().trim().min(3, "Say why, for the audit log.").max(300),
});

/** Adds credits (a 12-month lot) or removes unspent ones. Always audited. */
export async function adjustAiCreditsAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const parsed = aiAdjustSchema.safeParse(formToObject(form, ["tenantId", "credits", "reason"]));
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    await aiAdmin.adjustCredits(parsed.data.tenantId, Math.round(parsed.data.credits * 1000), parsed.data.reason);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  revalidatePath(`/admin/tenants/${parsed.data.tenantId}`);
  return { ok: true, message: parsed.data.credits > 0 ? "Credits added." : "Credits removed." };
}

const aiSwitchSchema = z.object({
  tenantId: z.union([z.uuid(), z.literal("all")]),
  disabled: z.enum(["true", "false"]).transform((v) => v === "true"),
  reason: z.string().trim().max(300).optional(),
});

/** Nexora's AI switch for one business, or for every business. */
export async function setAiDisabledAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const parsed = aiSwitchSchema.safeParse(formToObject(form, ["tenantId", "disabled", "reason"]));
  if (!parsed.success) return fieldErrors(parsed.error);
  const tenantId = parsed.data.tenantId === "all" ? null : parsed.data.tenantId;
  try {
    await aiAdmin.setPlatformAiDisabled(tenantId, parsed.data.disabled, parsed.data.reason);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  revalidatePath(tenantId ? `/admin/tenants/${tenantId}` : "/admin");
  return { ok: true, message: parsed.data.disabled ? "AI switched off." : "AI switched on." };
}
