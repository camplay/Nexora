import "server-only";
import { io } from "next/cache";
import { createServiceRoleClient } from "@/server/db/admin";
import { hashInviteToken } from "@/server/services/invitations";
import type { MemberRole } from "@/server/auth/roles";

/**
 * Invite acceptance for people who don't have an account yet.
 *
 * Uses the service-role client because there is no signed-in user. Possessing a valid,
 * unexpired, unused invitation token (32 random bytes, sent only to the invited person) is
 * what authorizes creating an account, and the account's email always comes from the
 * invitation row, never from the browser. Membership is then granted through the normal
 * accept_invitation() database function as the new user, which checks the email again.
 */

export type InvitationPreview = { email: string; role: MemberRole; tenantName: string };

export async function previewInvitation(token: string): Promise<InvitationPreview | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  await io();
  const admin = createServiceRoleClient();
  const { data } = await admin
    .from("invitations")
    .select("email, role, expires_at, accepted_at, revoked_at, tenants(name, status)")
    .eq("token_hash", hashInviteToken(token))
    .maybeSingle();
  if (!data || data.accepted_at || data.revoked_at || new Date(data.expires_at) < new Date()) return null;
  const tenant = data.tenants as unknown as { name: string; status: string } | null;
  if (!tenant || tenant.status === "cancelled") return null;
  return { email: data.email, role: data.role as MemberRole, tenantName: tenant.name };
}

export type CreateAccountResult = { ok: true; email: string } | { ok: false; reason: "invalid" | "exists" | "failed" };

/** Creates a confirmed account for the invited email with the chosen password. */
export async function createAccountForInvitation(token: string, password: string, fullName: string): Promise<CreateAccountResult> {
  const invite = await previewInvitation(token);
  if (!invite) return { ok: false, reason: "invalid" };
  const admin = createServiceRoleClient();
  const { error } = await admin.auth.admin.createUser({
    email: invite.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error) {
    if (/already|exists|registered/i.test(error.message)) return { ok: false, reason: "exists" };
    return { ok: false, reason: "failed" };
  }
  return { ok: true, email: invite.email };
}
