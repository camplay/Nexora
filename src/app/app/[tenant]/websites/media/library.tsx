"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyStateClient } from "./empty";
import type { ActionState } from "@/components/forms/form-bits";
import { formatBytes, type MediaItem } from "@/lib/media";
import { deleteMediaAction } from "../media-actions";
import { UploadButton } from "../image-picker";

export function MediaLibrary({ slug, items, editable }: { slug: string; items: MediaItem[]; editable: boolean }) {
  const router = useRouter();
  return (
    <div className="grid gap-4">
      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <UploadButton slug={slug} label="Upload image" onUploaded={() => router.refresh()} />
          <span className="text-caption text-muted-foreground">JPG, PNG, WebP, GIF or AVIF, up to 5 MB.</span>
        </div>
      )}
      {items.length === 0 ? (
        <EmptyStateClient />
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((m) => <MediaCard key={m.path} slug={slug} item={m} editable={editable} />)}
        </ul>
      )}
    </div>
  );
}

function MediaCard({ slug, item, editable }: { slug: string; item: MediaItem; editable: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(deleteMediaAction, {});
  return (
    <li className="grid gap-2 rounded-lg border bg-card p-2 shadow-xs">
      <a href={item.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-md bg-muted" aria-label={`Open ${item.name} in a new tab`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={item.url} alt="" loading="lazy" className="aspect-square w-full object-cover" />
      </a>
      <div className="flex items-center justify-between gap-2">
        <span className="text-caption text-muted-foreground">{formatBytes(item.size)}{item.createdAt ? ` · ${new Date(item.createdAt).toLocaleDateString()}` : ""}</span>
        {editable && (
          <form action={action} onSubmit={(e) => { if (!window.confirm("Delete this image? This can't be undone.")) e.preventDefault(); }}>
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="path" value={item.path} />
            <Button type="submit" size="icon" variant="ghost" aria-label="Delete image" disabled={pending}><Trash2 className="size-4" /></Button>
          </form>
        )}
      </div>
      {state.error && <p role="alert" className="text-caption text-destructive">{state.error}</p>}
    </li>
  );
}
