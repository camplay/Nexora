"use client";

import { createContext, startTransition, useActionState, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, CircleAlert, Eye, LoaderCircle, Monitor, Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/components/forms/form-bits";
import { isFromFrame, type ToFrame } from "@/site-engine/live-protocol";
import { cn } from "@/lib/utils";
import { publishSiteAction } from "./actions";

export type SaveStatus = { state: "saved" | "dirty" | "saving" | "error"; message?: string };
type Draft = { sections?: unknown[]; theme?: unknown; settings?: unknown };
type Selection = { id: string | null; from: "frame" | "editor"; n: number };

type LiveEditor = {
  draft: Draft;
  setDraft: (patch: Draft) => void;
  selection: Selection;
  select: (id: string | null, from: "frame" | "editor") => void;
  save: SaveStatus;
  setSave: (s: SaveStatus) => void;
  /** Saves now, if there are unsaved changes. True when everything is saved. */
  flush: () => Promise<boolean>;
  /** The section editor registers its save function here. */
  registerFlush: (fn: (() => Promise<boolean>) | null) => void;
};

const Ctx = createContext<LiveEditor | null>(null);

/** Shared state of one editor screen: the draft the preview shows, the picked section and save status. */
export function LiveEditorProvider({ children }: { children: React.ReactNode }) {
  const [draft, setDraftState] = useState<Draft>({});
  const [selection, setSelection] = useState<Selection>({ id: null, from: "editor", n: 0 });
  const [save, setSave] = useState<SaveStatus>({ state: "saved" });
  const flushFn = useRef<(() => Promise<boolean>) | null>(null);
  const flush = useCallback(async () => (flushFn.current ? flushFn.current() : true), []);
  const registerFlush = useCallback((fn: (() => Promise<boolean>) | null) => { flushFn.current = fn; }, []);
  const setDraft = useCallback((patch: Draft) => setDraftState((d) => ({ ...d, ...patch })), []);
  const select = useCallback((id: string | null, from: "frame" | "editor") => setSelection((s) => ({ id, from, n: s.n + 1 })), []);
  const value = useMemo(() => ({ draft, setDraft, selection, select, save, setSave, flush, registerFlush }), [draft, setDraft, selection, select, save, flush, registerFlush]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Null outside an editor screen, so editors also work on their own. */
export function useLiveEditor() {
  return useContext(Ctx);
}

const DESKTOP_WIDTH = 1280;
const PHONE_WIDTH = 390;

/**
 * The website, live, beside the editor. Desktop view renders at a real desktop width and is
 * scaled down to fit, so the layout matches what visitors see. Below the lg breakpoint it
 * opens full screen from a floating Preview button.
 */
export function LivePreviewPane({ src }: { src: string }) {
  const live = useLiveEditor();
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [ready, setReady] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const post = useCallback((msg: ToFrame) => {
    frame.current?.contentWindow?.postMessage(msg, window.location.origin);
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const draft = live?.draft;
  const draftRef = useRef(draft);
  useEffect(() => { draftRef.current = draft; }, [draft]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow || !isFromFrame(e.data)) return;
      if (e.data.type === "ready") {
        setReady(true);
        const d = draftRef.current;
        if (d && Object.keys(d).length) post({ source: "nexora-editor", type: "draft", ...d });
      } else if (e.data.type === "select") {
        live?.select(e.data.id, "frame");
        setMobileOpen(false);
      }
    };
    window.addEventListener("message", onMessage);
    post({ source: "nexora-editor", type: "hello" });
    return () => window.removeEventListener("message", onMessage);
  }, [live, post]);

  useEffect(() => {
    if (ready && draft && Object.keys(draft).length) post({ source: "nexora-editor", type: "draft", ...draft });
  }, [draft, ready, post]);

  const selection = live?.selection;
  useEffect(() => {
    if (ready && selection && selection.from === "editor") post({ source: "nexora-editor", type: "focus", id: selection.id });
  }, [selection, ready, post]);

  const width = device === "desktop" ? DESKTOP_WIDTH : PHONE_WIDTH;
  const scale = size.w ? Math.min(1, (size.w - (device === "phone" ? 32 : 0)) / width) : 1;
  const height = size.h ? size.h / scale - (device === "phone" ? 32 / scale : 0) : 800;

  return (
    <>
      <section
        aria-label="Live preview"
        className={cn(
          "flex min-h-0 flex-col bg-muted",
          // Phones and tablets: a full-screen sheet. Desktop: the right-hand column.
          mobileOpen ? "fixed inset-0 z-50" : "max-lg:invisible max-lg:fixed max-lg:inset-0 max-lg:-z-10",
          "lg:sticky lg:top-[var(--editor-top,0px)] lg:h-[calc(100dvh-var(--editor-top,0px))] lg:border-l",
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b bg-background px-3 py-2">
          <div role="group" aria-label="Preview size" className="inline-flex rounded-md border p-0.5">
            <DeviceButton active={device === "desktop"} onClick={() => setDevice("desktop")} label="Computer"><Monitor className="size-4" aria-hidden /></DeviceButton>
            <DeviceButton active={device === "phone"} onClick={() => setDevice("phone")} label="Phone"><Smartphone className="size-4" aria-hidden /></DeviceButton>
          </div>
          <p className="hidden truncate text-caption text-muted-foreground sm:block">Click any part of the page to edit it.</p>
          <Button type="button" variant="ghost" size="icon" className="lg:hidden" aria-label="Close preview" onClick={() => setMobileOpen(false)}><X className="size-5" /></Button>
        </div>
        <div ref={box} className="relative min-h-0 flex-1 overflow-hidden">
          {!ready && (
            <div className="absolute inset-0 grid place-items-center text-label text-muted-foreground">
              <span className="flex items-center gap-2"><LoaderCircle className="size-4 animate-spin" aria-hidden /> Loading preview…</span>
            </div>
          )}
          <div
            className={cn("absolute top-0 origin-top-left", device === "phone" && "top-4 overflow-hidden rounded-[1.75rem] border-[6px] border-foreground/80 shadow-xl")}
            style={{ width, height, transform: `scale(${scale})`, left: device === "phone" ? Math.max(0, (size.w - width * scale) / 2) : 0 }}
          >
            <iframe ref={frame} src={src} onLoad={() => post({ source: "nexora-editor", type: "hello" })} title="Live preview of this page" className={cn("size-full bg-white transition-opacity", ready ? "opacity-100" : "opacity-0")} />
          </div>
        </div>
      </section>
      <Button
        type="button"
        onClick={() => {
          setDevice(window.innerWidth < 640 ? "phone" : "desktop");
          setMobileOpen(true);
        }}
        className="fixed right-4 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 rounded-full shadow-lg md:bottom-4 lg:hidden"
      >
        <Eye className="size-4" aria-hidden /> Preview
      </Button>
    </>
  );
}

function DeviceButton({ active, onClick, label, children }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={label}
      className={cn("inline-flex h-7 items-center gap-1.5 rounded px-2 text-label font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring", active && "bg-muted text-foreground")}
    >
      {children}<span className="max-sm:sr-only">{label}</span>
    </button>
  );
}

/** "Saved", "Saving…", "Not saved yet" for the editor's top bar. */
export function SaveIndicator() {
  const live = useLiveEditor();
  const s = live?.save ?? { state: "saved" };
  const map = {
    saved: { icon: <Check className="size-4 text-success" aria-hidden />, text: "Draft saved" },
    dirty: { icon: <span className="size-2 rounded-full bg-warning" aria-hidden />, text: "Unsaved changes" },
    saving: { icon: <LoaderCircle className="size-4 animate-spin" aria-hidden />, text: "Saving…" },
    error: { icon: <CircleAlert className="size-4 text-destructive" aria-hidden />, text: s.message ?? "Couldn't save" },
  }[s.state];
  return (
    <span role="status" className={cn("flex min-w-0 items-center gap-1.5 text-label", s.state === "error" ? "text-destructive" : "text-muted-foreground")}>
      {map.icon}<span className="truncate">{map.text}</span>
    </span>
  );
}

/** Publishes the whole site from the editor, saving the open page first. */
export function PublishButton({ slug, siteId, live: isLive, pending }: { slug: string; siteId: string; live: boolean; /** Unpublished changes on the server when the page loaded. */ pending: boolean }) {
  const editor = useLiveEditor();
  const [busy, setBusy] = useState(false);
  const [, action] = useActionState<ActionState, FormData>(async (prev, form) => {
    const r = await publishSiteAction(prev, form);
    if (r.error) toast.error(r.error);
    else toast.success(isLive ? "Changes are live." : "Your website is live.");
    setBusy(false);
    return r;
  }, {});
  const unsaved = editor && editor.save.state !== "saved";
  return (
    <Button
      type="button"
      disabled={busy}
      aria-busy={busy}
      variant={pending || unsaved || !isLive ? "default" : "outline"}
      onClick={async () => {
        setBusy(true);
        const ok = editor ? await editor.flush() : true;
        if (!ok) {
          setBusy(false);
          toast.error("Fix the highlighted problem first, then publish.");
          return;
        }
        const form = new FormData();
        form.set("slug", slug);
        form.set("siteId", siteId);
        startTransition(() => action(form));
      }}
    >
      {busy ? "Publishing…" : isLive ? "Publish changes" : "Publish site"}
    </Button>
  );
}
