import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createUserClient } from "@/server/db/server";
import { publicEnv } from "@/env";
import type { MemberRole } from "@/server/auth/roles";

export function hashInviteToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Creates an invitation and returns the one-time link. Only the SHA-256 hash of the token
 * is stored; the database function checks the caller's permission and audits the change.
 */
export async function createInvitation(tenantId: string, email: string, role: MemberRole) {
  const token = randomBytes(32).toString("base64url");
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("create_invitation", {
    p_tenant: tenantId,
    p_email: email,
    p_role: role,
    p_token_hash: hashInviteToken(token),
  });
  if (error) throw new Error(friendlyDbError(error.message));
  return { link: `${publicEnv.NEXT_PUBLIC_SITE_URL}/invite/${token}` };
}

export async function acceptInvitation(token: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("accept_invitation", { p_token_hash: hashInviteToken(token) });
  if (error) throw new Error(friendlyDbError(error.message));
  const { data: tenant } = await supabase.from("tenants").select("slug").eq("id", data as string).single();
  return tenant?.slug as string;
}

export function friendlyDbError(message: string) {
  if (message.includes("not authorized")) return "You don't have permission to do that.";
  if (message.includes("tenants_slug_key")) return "That web address is already taken.";
  if (message.includes("at least one owner")) return "A business must keep at least one owner.";
  if (message.includes("different email")) return "This invitation was sent to a different email address.";
  if (message.includes("invalid or expired")) return "This invitation is no longer valid. Ask for a new one.";
  if (message.includes("sites_slug_key")) return "That site address is already taken.";
  if (message.includes("pages_site_id_path_key")) return "Another page already uses that address.";
  if (message.includes("domains_hostname_key")) return "That domain is already connected to a site.";
  if (message.includes("domains_hostname_check")) return "That doesn't look like a domain name.";
  if (message.includes("row-level security")) return "You don't have permission to do that.";
  // The customer-editor guard (sites.editing = 'content') explains itself in plain words.
  if (message.includes("managed by Nexora") || message.includes("words and photos in each block")) return message;
  return "Something went wrong. Please try again.";
}
