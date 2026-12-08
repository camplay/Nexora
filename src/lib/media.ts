// Shared by the server and the browser. No secrets here.

export const MEDIA_BUCKET = "site-media";
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_EXTENSIONS = ["jpg", "png", "webp", "gif", "avif"] as const;
export type MediaExtension = (typeof MEDIA_EXTENSIONS)[number];
export const MEDIA_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/avif";

/** Largest width or height we keep. Bigger photos are scaled down before upload. */
export const MEDIA_MAX_DIMENSION = 2000;

export type MediaItem = { path: string; name: string; url: string; size: number; createdAt: string | null };

const TYPE_TO_EXT: Record<string, MediaExtension> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export function extensionFor(type: string): MediaExtension | null {
  return TYPE_TO_EXT[type] ?? null;
}

/** Target size that fits inside max x max and keeps the aspect ratio. Never scales up. */
export function fitWithin(width: number, height: number, max = MEDIA_MAX_DIMENSION) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scaled: scale < 1 };
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Formats to try when re-encoding, best first. */
export function encodeTargets(sourceType: string) {
  return ["image/webp", sourceType === "image/png" ? "image/png" : "image/jpeg"];
}

/**
 * Browser only. Shrinks large photos and converts them to WebP so pages load fast.
 * Animated GIFs are kept as they are. Returns the original when converting doesn't help.
 */
export async function prepareImage(file: File): Promise<{ blob: Blob; type: string; ext: MediaExtension }> {
  const ext = extensionFor(file.type);
  if (!ext) throw new Error("Choose a JPG, PNG, WebP, GIF or AVIF image.");
  if (ext === "gif") {
    if (file.size > MEDIA_MAX_BYTES) throw new Error("That GIF is over 5 MB. Choose a smaller one.");
    return { blob: file, type: file.type, ext };
  }
  let out: { blob: Blob; type: string; ext: MediaExtension } | null = null;
  try {
    const bitmap = await createImageBitmap(file);
    const size = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    // WebP first. Safari on iPhone can't write WebP, so fall back to JPEG (or PNG for PNGs,
    // which may have see-through areas).
    for (const type of encodeTargets(file.type)) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
      if (blob && blob.type === type) {
        out = { blob, type, ext: extensionFor(type)! };
        break;
      }
    }
    if (out && !size.scaled && out.blob.size >= file.size) out = null; // original is already smaller
  } catch {
    out = null;
  }
  if (out) return out;
  if (file.size > MEDIA_MAX_BYTES) throw new Error("That image is over 5 MB and couldn't be shrunk. Choose a smaller one.");
  return { blob: file, type: file.type, ext };
}
