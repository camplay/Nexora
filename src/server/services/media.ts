import "server-only";
import { publicEnv } from "@/env";
import { createUserClient } from "@/server/db/server";
import { MEDIA_BUCKET, MEDIA_EXTENSIONS, type MediaExtension, type MediaItem } from "@/lib/media";

// Image library on Supabase Storage. Every call uses the signed-in user's client, so the
// storage policies (only this business's owners and admins) apply on top of the checks here.

export function mediaPublicUrl(path: string) {
  return `${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/${path}`;
}

export async function listMedia(tenantId: string): Promise<MediaItem[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .list(tenantId, { limit: 500, sortBy: { column: "created_at", order: "desc" } });
  if (error) throw error;
  return (data ?? [])
    .filter((f) => f.id && f.name !== ".emptyFolderPlaceholder")
    .map((f) => {
      const path = `${tenantId}/${f.name}`;
      return {
        path,
        name: f.name,
        url: mediaPublicUrl(path),
        size: Number((f.metadata as { size?: number } | null)?.size ?? 0),
        createdAt: f.created_at ?? null,
      };
    });
}

/** A one-time upload link for a new file in this business's folder, with a random name. */
export async function createUploadTarget(tenantId: string, ext: MediaExtension) {
  if (!MEDIA_EXTENSIONS.includes(ext)) throw new Error("That file type isn't supported.");
  const path = `${tenantId}/${crypto.randomUUID()}.${ext}`;
  const supabase = await createUserClient();
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error) throw error;
  return { path: data.path, token: data.token, url: mediaPublicUrl(data.path) };
}

/** Confirms an upload landed in this business's folder and returns its public link. */
export async function confirmUpload(tenantId: string, path: string) {
  const name = path.split("/")[1] ?? "";
  if (!path.startsWith(`${tenantId}/`) || !name) throw new Error("That upload wasn't found.");
  const supabase = await createUserClient();
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).list(tenantId, { search: name, limit: 1 });
  if (error) throw error;
  if (!data?.some((f) => f.name === name)) throw new Error("The upload didn't finish. Please try again.");
  return mediaPublicUrl(path);
}

/** Number of places in this business's website drafts or live pages that use the file. */
export async function mediaUsage(path: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("media_usage", { p_url: path });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function deleteMedia(tenantId: string, path: string) {
  if (!path.startsWith(`${tenantId}/`)) throw new Error("That image wasn't found.");
  const used = await mediaUsage(path);
  if (used > 0) {
    throw new Error(`This image is still used in ${used === 1 ? "one place" : `${used} places`} on your website. Replace it there first, then delete it.`);
  }
  const supabase = await createUserClient();
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).remove([path]);
  if (error) throw error;
  if (!data?.length) throw new Error("That image wasn't found, or you can't delete it.");
}
