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
  /** The combined status of everything that saves on this screen. */
  save: SaveStatus;
  setSave: (key: string, s: SaveStatus) => void;
  /** Saves everything now. True when all of it is saved. */
  flush: () => Promise<boolean>;
  /** Each autosaving part registers its save function here. */
  registerFlush: (key: string, fn: (() => Promise<boolean>) | null) => void;
};

const Ctx = createContext<LiveEditor | null>(null);
const RANK = { saved: 0, dirty: 1, saving: 2, error: 3 } as const;

/** Shared state of one editor screen: the draft the preview shows, the picked section and save status. */
export function LiveEditorProvider({ children }: { children: React.ReactNode }) {
  const [draft, setDraftState] = useState<Draft>({});
  const [selection, setSelection] = useState<Selection>({ id: null, from: "editor", n: 0 });
  const [saves, setSaves] = useState<Record<string, SaveStatus>>({});
  const flushers = useRef(new Map<string, () => Promise<boolean>>());
  const flush = useCallback(async () => {
    const results = await Promise.all([...flushers.current.values()].map((fn) => fn()));
    return results.every(Boolean);
  }, []);
  const registerFlush = useCallback((key: string, fn: (() => Promise<boolean>) | null) => {
    if (fn) flushers.current.set(key, fn);
    else flushers.current.delete(key);
  }, []);
  const setSave = useCallback((key: string, st: SaveStatus) => setSaves((m) => ({ ...m, [key]: st })), []);
  const save = useMemo(() => Object.values(saves).reduce<SaveStatus>((worst, st) => (RANK[st.state] > RANK[worst.state] ? st : worst), { state: "saved" }), [saves]);
  const setDraft = useCallback((patch: Draft) => setDraftState((d) => ({ ...d, ...patch })), []);
  const select = useCallback((id: string | null, from: "frame" | "editor") => setSelection((s) => ({ id, from, n: s.n + 1 })), []);
  const value = useMemo(() => ({ draft, setDraft, selection, select, save, setSave, flush, registerFlush }), [draft, setDraft, selection, select, save, setSave, flush, registerFlush]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Null outside an editor screen, so editors also work on their own. */
export function useLiveEditor() {
  return useContext(Ctx);
}

const SIGNED_OUT = "You've been signed out. Copy any new text, then reload to sign in.";

/**
 * Saves a value a moment after it stops changing. Slow saves never overwrite newer edits, the
 * page warns before closing with unsaved work, and Publish can save everything first.
 */
export function useAutosave<T>({ key, value, save, enabled, delay = 1200 }: { key: string; value: T; save: (v: T) => Promise<ActionState>; enabled: boolean; delay?: number }) {
  const live = useLiveEditor();
  const [status, setStatus] = useState<SaveStatus>({ state: "saved" });
  const latest = useRef({ value, version: 0 });
  const savedVersion = useRef(0);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; }, [save]);

  const setSave = live?.setSave;
  const report = useCallback((s: SaveStatus) => {
    setStatus(s);
    setSave?.(key, s);
  }, [setSave, key]);

  /** Call after every edit. */
  const touch = useCallback((next: T) => {
    latest.current = { value: next, version: latest.current.version + 1 };
    report({ state: "dirty" });
  }, [report]);

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) await inFlight.current;
    const { value: snapshot, version } = latest.current;
    if (version === savedVersion.current) return true;
    report({ state: "saving" });
    const run = (async () => {
      try {
        const r = await saveRef.current(snapshot);
        if (r.error) {
          report({ state: "error", message: r.error.includes("NEXT_REDIRECT") ? SIGNED_OUT : r.error });
          return false;
        }
        savedVersion.current = version;
        report(latest.current.version === version ? { state: "saved" } : { state: "dirty" });
        return true;
      } catch (e) {
        // The action redirects to sign-in when the session has ended.
        const signedOut = String((e as { digest?: unknown })?.digest ?? "").startsWith("NEXT_REDIRECT");
        report({ state: "error", message: signedOut ? SIGNED_OUT : "Couldn't save. Check your connection." });
        return false;
      }
    })();
    inFlight.current = run;
    const ok = await run;
    inFlight.current = null;
    return ok;
  }, [report]);

  useEffect(() => {
    if (!enabled || status.state !== "dirty") return;
    const t = window.setTimeout(() => void saveNow(), delay);
    return () => window.clearTimeout(t);
  }, [value, status.state, enabled, saveNow, delay]);

  const registerFlush = live?.registerFlush;
  useEffect(() => {
    if (!registerFlush) return;
    registerFlush(key, saveNow);
    return () => registerFlush(key, null);
  }, [registerFlush, key, saveNow]);

  useEffect(() => {
    if (status.state === "saved") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status.state]);

  return { status, touch, saveNow };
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
