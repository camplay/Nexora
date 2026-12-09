"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition } from "react";
import { ImageIcon, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MEDIA_ACCEPT, MEDIA_BUCKET, prepareImage, type MediaItem } from "@/lib/media";
import { finishUploadAction, listMediaAction, startUploadAction } from "./media-actions";

/** The business whose image library the pickers below use. */
const MediaSlug = createContext<string | null>(null);
export const MediaProvider = MediaSlug.Provider;

async function storageClient() {
  // Loaded on the first upload only: supabase-js is ~67 KB gzipped and most visits to the
  // website screens never upload anything.
  const { createClient } = await import("@supabase/supabase-js");
  // Publishable key only. The one-time upload token from the server is what allows the upload.
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from(MEDIA_BUCKET);
}

/** Shrinks the image in the browser, uploads it to this business's folder and returns its link. */
export async function uploadImage(slug: string, file: File): Promise<string> {
  const prepared = await prepareImage(file);
  const start = await startUploadAction(slug, prepared.ext);
  if (!start.ok) throw new Error(start.error);
  const { error } = await (await storageClient()).uploadToSignedUrl(start.data.path, start.data.token, prepared.blob, {
    contentType: prepared.type,
    cacheControl: "31536000",
  });
  if (error) throw new Error(error.message.includes("size") ? "That image is too large (5 MB max)." : "The upload failed. Please try again.");
  const done = await finishUploadAction(slug, start.data.path);
  if (!done.ok) throw new Error(done.error);
  return done.data.url;
}

/** Upload button with progress and error text. Calls onUploaded with the new image link. */
export function UploadButton({ slug, onUploaded, label = "Upload", disabled }: { slug: string; onUploaded: (url: string) => void; label?: string; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-grid gap-1">
      <input
        ref={input}
        type="file"
        accept={MEDIA_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          setError(null);
          try {
            onUploaded(await uploadImage(slug, file));
          } catch (err) {
            setError(err instanceof Error ? err.message : "The upload failed. Please try again.");
          } finally {
            setBusy(false);
          }
        }}
      />
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />}
        {busy ? "Uploading…" : label}
      </Button>
      {error && <span role="alert" className="text-caption text-destructive">{error}</span>}
    </span>
  );
}

function LibraryDialog({ slug, open, onOpenChange, onPick }: { slug: string; open: boolean; onOpenChange: (o: boolean) => void; onPick: (url: string) => void }) {
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!open) return;
    start(async () => {
      const r = await listMediaAction(slug);
      if (r.ok) { setItems(r.data); setError(null); } else setError(r.error);
    });
  }, [open, slug]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Image library</DialogTitle>
          <DialogDescription>Pick an image you uploaded before, or upload a new one.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <UploadButton slug={slug} label="Upload new" onUploaded={(url) => { onPick(url); onOpenChange(false); }} />
        </div>
        {error && <p role="alert" className="text-label text-destructive">{error}</p>}
        {pending && !items && <p className="text-label text-muted-foreground">Loading images…</p>}
        {items && items.length === 0 && <p className="rounded-md border border-dashed p-6 text-center text-label text-muted-foreground">No images yet. Upload your first one.</p>}
        {items && items.length > 0 && (
          <ul className="grid max-h-[60vh] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3 md:grid-cols-4">
            {items.map((m) => (
              <li key={m.path}>
                <button
                  type="button"
                  onClick={() => { onPick(m.url); onOpenChange(false); }}
                  className="group block w-full overflow-hidden rounded-md border bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  aria-label={`Use image ${m.name}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={m.url} alt="" loading="lazy" className="aspect-square w-full object-cover transition group-hover:opacity-90" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * An image field: a link box plus Upload and Library buttons and a small preview.
 * Pass `name` to submit it with a regular form.
 */
export function ImagePicker({ id, name, value, onChange, disabled, slug: slugProp }: { id: string; name?: string; value: string; onChange: (url: string) => void; disabled?: boolean; slug?: string }) {
  const fromContext = useContext(MediaSlug);
  const slug = slugProp ?? fromContext;
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-2">
      <div className="flex items-start gap-2">
        <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {value ? <img src={value} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
        </div>
        <Input id={id} name={name} type="url" value={value} placeholder="https://" disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        {value && !disabled && (
          <Button type="button" size="icon" variant="ghost" aria-label="Remove image" onClick={() => onChange("")}><X className="size-4" /></Button>
        )}
      </div>
      {slug && !disabled && (
        <div className="flex flex-wrap gap-2">
          <UploadButton slug={slug} onUploaded={onChange} />
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}><ImageIcon className="size-4" aria-hidden /> Choose from library</Button>
          <LibraryDialog slug={slug} open={open} onOpenChange={setOpen} onPick={onChange} />
        </div>
      )}
    </div>
  );
}

/** ImagePicker for regular (uncontrolled) forms. */
export function ImageFormField({ id, name, defaultValue, disabled, slug }: { id: string; name: string; defaultValue?: string; disabled?: boolean; slug: string }) {
  const [value, setValue] = useState(defaultValue ?? "");
  return <ImagePicker id={id} name={name} value={value} onChange={setValue} disabled={disabled} slug={slug} />;
}
