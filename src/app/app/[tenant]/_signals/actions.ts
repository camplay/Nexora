"use server";

import { revalidatePath } from "next/cache";
import { isSignalKey } from "@/lib/signals";
import { requireTenantRole } from "@/server/auth/tenant";
import { dismissSignal } from "@/server/services/signals";

/** "Not today" on a Needs-a-look card. Any member may hide signals for themselves. */
export async function dismissSignalAction(slug: string, key: string): Promise<{ ok: boolean }> {
  if (!/^[a-z0-9-]{1,63}$/.test(slug) || !isSignalKey(key)) return { ok: false };
  const ctx = await requireTenantRole(slug, "viewer");
  await dismissSignal(ctx, key);
  revalidatePath(`/app/${ctx.tenant.slug}`);
  return { ok: true };
}
