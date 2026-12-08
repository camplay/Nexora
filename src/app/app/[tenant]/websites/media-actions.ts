"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { requireTenantRole } from "@/server/auth/tenant";
import { errorMessage } from "@/server/actions";
import { recordAuditEvent } from "@/server/services/tenants";
import * as media from "@/server/services/media";
import { MEDIA_EXTENSIONS, type MediaItem } from "@/lib/media";

// Image library. The business always comes from the URL slug and the caller's membership;
// the storage policies check the same thing again for every file.

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const pathSchema = z.string().regex(/^[0-9a-f-]{36}\/[a-z0-9][a-z0-9-]{0,80}\.(jpg|jpeg|png|webp|gif|avif)$/);

export async function listMediaAction(slug: string): Promise<Result<MediaItem[]>> {
  try {
    const ctx = await requireTenantRole(slug, "staff");
    return { ok: true, data: await media.listMedia(ctx.tenant.id) };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

export async function startUploadAction(slug: string, ext: string): Promise<Result<{ path: string; token: string }>> {
  try {
    const ctx = await requireTenantRole(slug, "staff", { write: true });
    const parsed = z.enum(MEDIA_EXTENSIONS).safeParse(ext);
    if (!parsed.success) return { ok: false, error: "Choose a JPG, PNG, WebP, GIF or AVIF image." };
    const target = await media.createUploadTarget(ctx.tenant.id, parsed.data);
    return { ok: true, data: { path: target.path, token: target.token } };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

export async function finishUploadAction(slug: string, path: string): Promise<Result<{ url: string }>> {
  try {
    const ctx = await requireTenantRole(slug, "staff", { write: true });
    const parsed = pathSchema.safeParse(path);
    if (!parsed.success) return { ok: false, error: "That upload wasn't found." };
    const url = await media.confirmUpload(ctx.tenant.id, parsed.data);
    if (ctx.impersonationId) {
      await recordAuditEvent({ tenantId: ctx.tenant.id, action: "media.uploaded", targetType: "media", targetId: parsed.data, impersonationId: ctx.impersonationId });
    }
    revalidatePath(`/app/${ctx.tenant.slug}/websites/media`);
    return { ok: true, data: { url } };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

export async function deleteMediaAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(String(form.get("slug") ?? ""), "admin", { write: true });
    const parsed = pathSchema.safeParse(form.get("path"));
    if (!parsed.success) return { error: "That image wasn't found." };
    await media.deleteMedia(ctx.tenant.id, parsed.data);
    await recordAuditEvent({ tenantId: ctx.tenant.id, action: "media.deleted", targetType: "media", targetId: parsed.data, impersonationId: ctx.impersonationId ?? undefined });
    revalidatePath(`/app/${ctx.tenant.slug}/websites/media`);
    return { ok: true, message: "Image deleted." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
