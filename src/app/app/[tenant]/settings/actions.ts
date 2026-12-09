"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { requireTenantRole } from "@/server/auth/tenant";
import { roleAtLeast, MEMBER_ROLES, type MemberRole } from "@/server/auth/roles";
import { errorMessage, fieldErrors, formToObject } from "@/server/actions";
import { createInvitation } from "@/server/services/invitations";
import { setTenantAiEnabled } from "@/server/services/ai-admin";
import { revalidateTenantSites } from "@/server/services/sites";
import { recordAuditEvent, removeMember, setMemberRole, updateBusinessProfile, updateTenantName } from "@/server/services/tenants";
import { blanksToNull, businessProfileSchema, inviteSchema } from "@/lib/validation";
import { NOTIFICATION_KINDS, type NotificationKind } from "@/lib/notifications";
import { saveMutedKinds } from "@/server/services/notifications";

// The tenant always comes from the URL slug resolved on the server and checked against the
// caller's membership. Any tenant id in the form body is ignored.
const slugOf = (form: FormData) => String(form.get("slug") ?? "");

export async function saveBusinessAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "admin", { write: true });
    const name = z.string().trim().min(1, "Enter the business name.").max(120).safeParse(form.get("name"));
    if (!name.success) return fieldErrors(name.error);
    const parsed = businessProfileSchema.safeParse(
      formToObject(form, ["legal_name", "phone", "email", "website_url", "address_line1", "address_line2", "city", "region", "postal_code", "review_url"]),
    );
    if (!parsed.success) return fieldErrors(parsed.error);
    await updateTenantName(ctx.tenant.id, name.data);
    await updateBusinessProfile(ctx.tenant.id, blanksToNull(parsed.data));
    await revalidateTenantSites(ctx.tenant.id);
    if (ctx.impersonationId) {
      await recordAuditEvent({ tenantId: ctx.tenant.id, action: "business.updated", impersonationId: ctx.impersonationId });
    }
    revalidatePath(`/app/${ctx.tenant.slug}/settings`);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function inviteStaffAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "admin", { write: true });
    const parsed = inviteSchema.safeParse(formToObject(form, ["email", "role"]));
    if (!parsed.success) return fieldErrors(parsed.error);
    if (!roleAtLeast(ctx.role, parsed.data.role === "owner" ? "owner" : "admin")) {
      return { error: "Only owners can invite another owner." };
    }
    const { link } = await createInvitation(ctx.tenant.id, parsed.data.email, parsed.data.role);
    revalidatePath(`/app/${ctx.tenant.slug}/settings`);
    return { ok: true, message: `Invitation created for ${parsed.data.email}. Send them this link:`, link };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function changeRoleAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "owner", { write: true });
    const userId = z.uuid().parse(form.get("userId"));
    const role = z.enum(MEMBER_ROLES).parse(form.get("role")) as MemberRole;
    await setMemberRole(ctx.tenant.id, userId, role);
    revalidatePath(`/app/${ctx.tenant.slug}/settings`);
    return { ok: true, message: "Role updated." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function removeMemberAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "admin", { write: true });
    const userId = z.uuid().parse(form.get("userId"));
    await removeMember(ctx.tenant.id, userId);
    revalidatePath(`/app/${ctx.tenant.slug}/settings`);
    return { ok: true, message: "Removed." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

/** The business's AI switch. Owners and admins can turn AI off; only owners turn it back on. */
export async function setAiEnabledAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const enable = form.get("enabled") === "true";
    const ctx = await requireTenantRole(slugOf(form), enable ? "owner" : "admin", { write: true });
    await setTenantAiEnabled(ctx.tenant.id, enable);
    revalidatePath(`/app/${ctx.tenant.slug}`, "layout");
    return { ok: true, message: enable ? "AI is on." : "AI is off. Nothing AI-powered will run until an owner turns it back on." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

/** A person's own notification choices. Personal, so it works even while the business is suspended. */
export async function saveNotificationPrefsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(slugOf(form), "staff");
    const on = new Set(form.getAll("on").map(String));
    const muted = NOTIFICATION_KINDS.filter((k): k is NotificationKind => !on.has(k));
    await saveMutedKinds(ctx.tenant.id, ctx.profile.id, muted);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
