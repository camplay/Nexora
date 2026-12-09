"use server";

import { formatPhone } from "@/lib/crm";
import { getTenantContext } from "@/server/auth/tenant";
import { searchContacts } from "@/server/services/crm";

export type CommandResult = { id: string; label: string; detail: string; href: string };

/**
 * Quick customer search for the ⌘K menu. The slug is only a lookup key: getTenantContext
 * checks membership (404 otherwise) and the query runs as the user, so RLS applies.
 */
export async function commandSearchAction(slug: string, query: string): Promise<CommandResult[]> {
  if (typeof slug !== "string" || typeof query !== "string" || !/^[a-z0-9-]{1,63}$/.test(slug)) return [];
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const ctx = await getTenantContext(slug);
  const contacts = await searchContacts(ctx.tenant.id, q);
  return contacts.map((c) => ({
    id: c.id,
    label: c.name,
    detail: [c.phone ? formatPhone(c.phone) : null, c.email].filter(Boolean).join(" · "),
    href: `/app/${slug}/contacts/${c.id}`,
  }));
}
