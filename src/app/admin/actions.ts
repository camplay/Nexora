"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { requirePlatformAdmin } from "@/server/auth/session";
import { IMPERSONATION_COOKIE } from "@/server/auth/tenant";
import { errorMessage, fieldErrors, formToObject } from "@/server/actions";
import { createInvitation } from "@/server/services/invitations";
import { revalidateTenantSites } from "@/server/services/sites";
import {
  createTenant,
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
