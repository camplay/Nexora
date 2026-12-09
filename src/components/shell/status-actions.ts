"use server";

import { getTenantContext } from "@/server/auth/tenant";
import { listNotifications, markRead, shellCounts, type NotificationRow, type ShellCounts } from "@/server/services/notifications";

/**
 * The shell's live numbers and the notification list. The slug is only a lookup key:
 * getTenantContext checks membership, and every query runs as the user (RLS).
 */

const SLUG = /^[a-z0-9-]{1,63}$/;
const UUID = /^[0-9a-f-]{36}$/i;

export async function shellCountsAction(slug: string): Promise<ShellCounts | null> {
  if (typeof slug !== "string" || !SLUG.test(slug)) return null;
  const ctx = await getTenantContext(slug);
  return shellCounts(ctx);
}

export async function notificationsAction(slug: string): Promise<NotificationRow[]> {
  if (typeof slug !== "string" || !SLUG.test(slug)) return [];
  const ctx = await getTenantContext(slug);
  return listNotifications(ctx.tenant.id, ctx.profile.id);
}

/** Marks one notification (or all, with id null) read. Reading needs no write access. */
export async function markNotificationReadAction(slug: string, id: string | null): Promise<void> {
  if (typeof slug !== "string" || !SLUG.test(slug)) return;
  if (id !== null && (typeof id !== "string" || !UUID.test(id))) return;
  const ctx = await getTenantContext(slug);
  await markRead(ctx.tenant.id, ctx.profile.id, id);
}
