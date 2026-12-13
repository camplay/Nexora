"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { REWRITE_INSTRUCTIONS, type RewriteInstruction } from "@/lib/ai/rewrite";
import type { StoredSection } from "@/site-engine/registry";
import { describeImageAction, rewriteFieldAction, suggestSeoAction } from "./ai-actions";

/**
 * AI helpers inside the website editor. The editor wraps itself in <AiEditorProvider> and
 * each block in <AiSectionProvider>; text fields then render <AiRewriteButton>. When AI is
 * off (no key yet, or the viewer can't edit) every helper renders nothing.
 */

type EditorCtx = { slug: string; siteId: string; enabled: boolean };
const EditorContext = createContext<EditorCtx>({ slug: "", siteId: "", enabled: false });
export const AiEditorProvider = EditorContext.Provider;

type SectionCtx = { type: string; data: Record<string, unknown> } | null;
const SectionContext = createContext<SectionCtx>(null);
export const AiSectionProvider = SectionContext.Provider;

export function useAiEnabled() {
  return useContext(EditorContext).enabled;
}

const MENU: RewriteInstruction[] = ["improve", "shorter", "friendlier", "professional", "local", "grammar"];

/** A small "AI" menu next to a text field's label. Replaces the text and offers Undo. */
export function AiRewriteButton({ fieldName, label, value, onChange }: { fieldName: string; label: string; value: string; onChange: (v: string) => void }) {
  const editor = useContext(EditorContext);
  const section = useContext(SectionContext);
  const [pending, start] = useTransition();
  if (!editor.enabled || !section) return null;

  const run = (instruction: RewriteInstruction) =>
    start(async () => {
      const before = value;
      const r = await rewriteFieldAction({ slug: editor.slug, siteId: editor.siteId, sectionType: section.type, fieldName, value, instruction, section: section.data });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      onChange(r.value);
      toast.success(`${label}: rewritten. Save the draft to keep it.`, { action: { label: "Undo", onClick: () => onChange(before) } });
    });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-caption" disabled={pending} aria-label={`Rewrite ${label} with AI`}>
          {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Sparkles className="size-3.5" aria-hidden />}
          {pending ? "Writing…" : "AI"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="grid gap-0.5">
          Rewrite with AI
          <span className="text-caption font-normal text-muted-foreground">About 2 credits</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {!value.trim() ? (
          <DropdownMenuItem onSelect={() => run("write")}>{REWRITE_INSTRUCTIONS.write.label}</DropdownMenuItem>
        ) : (
          MENU.map((k) => <DropdownMenuItem key={k} onSelect={() => run(k)}>{REWRITE_INSTRUCTIONS[k].label}</DropdownMenuItem>)
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Photos on the page that have an image but no description, as [section index, path to the alt field, url]. */
export function photosMissingAlt(sections: StoredSection[]) {
  const out: { section: number; item: number | null; listKey: string | null; url: string; context: string }[] = [];
  sections.forEach((s, i) => {
    const d = s.data;
    const heading = String(d.heading ?? "");
    if (typeof d.image === "string" && d.image && "imageAlt" in d && !d.imageAlt) out.push({ section: i, item: null, listKey: null, url: d.image, context: `${s.type} block "${heading}"` });
    for (const [k, v] of Object.entries(d)) {
      if (!Array.isArray(v)) continue;
      v.forEach((item, j) => {
        const it = item as Record<string, unknown>;
        if (it && typeof it.src === "string" && it.src && "alt" in it && !it.alt) out.push({ section: i, item: j, listKey: k, url: it.src, context: `${s.type} block "${heading}", photo ${j + 1}` });
      });
    }
  });
  return out;
}

/** "Describe photos with AI": fills empty photo descriptions on this page. */
export function DescribePhotosButton({ sections, onChange }: { sections: StoredSection[]; onChange: (next: StoredSection[]) => void }) {
  const editor = useContext(EditorContext);
  const [pending, start] = useTransition();
  const missing = photosMissingAlt(sections);
  if (!editor.enabled || missing.length === 0) return null;

  const run = () =>
    start(async () => {
      let next = sections;
      let done = 0;
      let failed = "";
      for (const m of missing) {
        const r = await describeImageAction({ slug: editor.slug, siteId: editor.siteId, url: m.url, context: m.context });
        if (!r.ok) {
          failed = r.error;
          continue;
        }
        done++;
        next = next.map((s, i) => {
          if (i !== m.section) return s;
          if (m.listKey === null) return { ...s, data: { ...s.data, imageAlt: r.value } };
          const list = (s.data[m.listKey] as Record<string, unknown>[]).map((it, j) => (j === m.item ? { ...it, alt: r.value } : it));
          return { ...s, data: { ...s.data, [m.listKey]: list } };
        });
      }
      if (done) {
        onChange(next);
        toast.success(`Described ${done} ${done === 1 ? "photo" : "photos"}. Check them, then save the draft.`);
      }
      if (failed) toast.error(failed);
    });

  return (
    <Button type="button" variant="outline" size="sm" onClick={run} disabled={pending}>
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
      {pending ? "Describing photos…" : `Describe ${missing.length} ${missing.length === 1 ? "photo" : "photos"} with AI`}
      {!pending && <span className="font-normal text-muted-foreground">· under 1 credit each</span>}
    </Button>
  );
}

export type SeoFill = { title: string; description: string; ogTitle: string; ogDescription: string; focusKeyword: string };

/** "Suggest with AI" in the page's SEO settings. Fills the form; the owner reviews and saves. */
export function SuggestSeoButton({ slug, siteId, pageId, onSuggest }: { slug: string; siteId: string; pageId: string; onSuggest: (s: SeoFill) => void }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button" variant="outline" size="sm" disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await suggestSeoAction({ slug, siteId, pageId });
            if (!r.ok) {
              toast.error(r.error);
              return;
            }
            onSuggest(r.value);
            setNote("Suggestions filled in below. Review them, then save.");
          })
        }
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
        {pending ? "Thinking…" : "Suggest with AI"}
      </Button>
      {note ? <span role="status" className="text-caption text-muted-foreground">{note}</span> : <span className="text-caption text-muted-foreground">About 3 credits</span>}
    </div>
  );
}
