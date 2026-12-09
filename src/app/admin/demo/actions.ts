"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms/form-bits";
import { requirePlatformAdmin } from "@/server/auth/session";
import { errorMessage } from "@/server/actions";
import { DEMO_TENANT } from "@/server/demo/data";
import { loadDemo, removeDemo } from "@/server/services/demo";

export async function loadDemoAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const reset = form.get("mode") === "reset";
  try {
    await loadDemo();
  } catch (e) {
    return { error: errorMessage(e) };
  }
  revalidatePath("/admin", "layout");
  return { ok: true, message: reset ? "Demo data reset. Everything is fresh again, with dates around today." : "Demo business loaded. Open it below." };
}

export async function removeDemoAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  if (String(form.get("confirm") ?? "").trim().toLowerCase() !== DEMO_TENANT.slug) {
    return { error: "Check the highlighted field.", fieldErrors: { confirm: `Type ${DEMO_TENANT.slug} to confirm.` } };
  }
  try {
    const removed = await removeDemo();
    revalidatePath("/admin", "layout");
    return { ok: true, message: removed ? "Demo business removed." : "There was no demo business to remove." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
