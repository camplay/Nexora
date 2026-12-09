"use client";

import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SECTIONS, SECTION_TYPES, type SectionType } from "@/site-engine/registry";
import { cn } from "@/lib/utils";

const GROUPS: { label: string; types: SectionType[] }[] = [
  { label: "Introduce your business", types: ["hero", "about", "richText"] },
  { label: "Show what you do", types: ["services", "process", "gallery", "serviceArea"] },
  { label: "Build trust", types: ["testimonials", "features", "stats", "faq"] },
  { label: "Get customers in touch", types: ["cta", "contact", "booking"] },
];

/** A visual "Add a section" chooser: a small sketch of each section, grouped by what it's for. */
export function BlockPicker({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (open: boolean) => void; onPick: (type: SectionType) => void }) {
  const listed = new Set(GROUPS.flatMap((g) => g.types));
  const others = SECTION_TYPES.filter((t) => !listed.has(t) && !("custom" in SECTIONS[t] && SECTIONS[t].custom));
  const groups = others.length ? [...GROUPS, { label: "More", types: others }] : GROUPS;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl"
        // The editor moves focus to the new section itself.
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Add a section</DialogTitle>
          <DialogDescription>Pick what you want to show. It comes with sample text you can change.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6">
          {groups.map((g) => (
            <section key={g.label} className="grid gap-2">
              <h3 className="text-overline text-muted-foreground">{g.label}</h3>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                {g.types.map((t) => (
                  <li key={t}>
                    <button
                      type="button"
                      onClick={() => onPick(t)}
                      className="group grid h-full w-full content-start gap-2 rounded-lg border bg-card p-2 text-left transition-colors hover:border-info hover:bg-info/5 focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <BlockThumb type={t} />
                      <span className="px-1 font-medium">{SECTIONS[t].label}</span>
                      <span className="px-1 pb-1 text-caption text-muted-foreground">{SECTIONS[t].description}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A thin "+" between sections that opens the picker for that spot. */
export function InsertHere({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <div className="group/insert relative flex h-3 items-center justify-center">
      <span className="absolute inset-x-2 top-1/2 h-px bg-info/0 transition-colors group-hover/insert:bg-info/50 group-focus-within/insert:bg-info/50" aria-hidden />
      <Button
        type="button"
        size="icon-sm"
        variant="outline"
        onClick={onClick}
        aria-label={label}
        title="Add a section here"
        className="relative size-6 rounded-full bg-background opacity-0 transition-opacity group-hover/insert:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
      >
        <Plus className="size-3.5" />
      </Button>
    </div>
  );
}

const bar = "rounded-sm bg-foreground/15";

/** A tiny sketch of a section's layout, so owners can recognise it without reading. */
export function BlockThumb({ type, className }: { type: SectionType; className?: string }) {
  const frame = cn("relative h-20 w-full overflow-hidden rounded-md border bg-muted/40 p-2", className);
  switch (type) {
    case "hero":
      return (
        <div className={cn(frame, "grid place-items-center bg-foreground/80")} aria-hidden>
          <div className="grid w-3/4 justify-items-center gap-1.5">
            <div className="h-2.5 w-4/5 rounded-sm bg-background/80" />
            <div className="h-1.5 w-3/5 rounded-sm bg-background/40" />
            <div className="mt-1 flex gap-1"><div className="h-2.5 w-8 rounded-sm bg-info" /><div className="h-2.5 w-8 rounded-sm border border-background/60" /></div>
          </div>
        </div>
      );
    case "about":
      return (
        <div className={cn(frame, "grid grid-cols-2 items-center gap-2")} aria-hidden>
          <div className="grid gap-1"><div className={cn(bar, "h-2 w-4/5 bg-foreground/30")} /><div className={cn(bar, "h-1.5")} /><div className={cn(bar, "h-1.5")} /><div className={cn(bar, "h-1.5 w-2/3")} /></div>
          <div className="h-14 rounded bg-info/25" />
        </div>
      );
    case "richText":
      return (
        <div className={cn(frame, "grid content-center justify-items-center gap-1")} aria-hidden>
          <div className={cn(bar, "h-2 w-1/3 bg-foreground/30")} />
          {[90, 95, 85, 92, 60].map((w, i) => <div key={i} className={cn(bar, "h-1.5")} style={{ width: `${w * 0.7}%` }} />)}
        </div>
      );
    case "services":
      return (
        <div className={cn(frame, "grid content-center gap-1.5")} aria-hidden>
          <div className={cn(bar, "h-2 w-2/5 bg-foreground/30")} />
          <div className="grid grid-cols-3 gap-1">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="grid h-5 content-center gap-0.5 rounded-sm border bg-background px-1"><div className={cn(bar, "h-1 w-3/4 bg-foreground/30")} /><div className={cn(bar, "h-1")} /></div>)}</div>
        </div>
      );
    case "process":
      return (
        <div className={cn(frame, "grid grid-cols-3 content-center gap-2")} aria-hidden>
          {[1, 2, 3].map((n) => <div key={n} className="grid justify-items-center gap-1"><div className="grid size-5 place-items-center rounded-full bg-info text-[0.6rem] font-bold text-white">{n}</div><div className={cn(bar, "h-1.5 w-full")} /><div className={cn(bar, "h-1 w-3/4")} /></div>)}
        </div>
      );
    case "gallery":
      return (
        <div className={cn(frame, "grid grid-cols-4 grid-rows-2 gap-1")} aria-hidden>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <div key={i} className={cn("rounded-sm", i % 3 === 0 ? "bg-info/35" : "bg-info/20")} />)}
        </div>
      );
    case "serviceArea":
      return (
        <div className={cn(frame, "grid content-center gap-1.5")} aria-hidden>
          <div className={cn(bar, "h-2 w-2/5 bg-foreground/30")} />
          <div className="flex flex-wrap gap-1">{[10, 14, 8, 12, 9, 13, 11].map((w, i) => <div key={i} className="h-3 rounded-full border bg-background" style={{ width: `${w * 3}px` }} />)}</div>
        </div>
      );
    case "testimonials":
      return (
        <div className={cn(frame, "grid grid-cols-3 content-center gap-1")} aria-hidden>
          {[0, 1, 2].map((i) => <div key={i} className="grid gap-0.5 rounded-sm border bg-background p-1"><div className="text-[0.5rem] leading-none text-warning">★★★★★</div><div className={cn(bar, "h-1")} /><div className={cn(bar, "h-1")} /><div className={cn(bar, "h-1 w-1/2 bg-foreground/30")} /></div>)}
        </div>
      );
    case "features":
      return (
        <div className={cn(frame, "grid grid-cols-2 content-center gap-x-2 gap-y-1.5")} aria-hidden>
          {[0, 1, 2, 3].map((i) => <div key={i} className="flex items-center gap-1"><div className="size-2.5 shrink-0 rounded-full bg-success/60" /><div className={cn(bar, "h-1.5 w-full")} /></div>)}
        </div>
      );
    case "stats":
      return (
        <div className={cn(frame, "grid grid-cols-3 content-center gap-1 bg-info/70")} aria-hidden>
          {["12+", "4.9", "800"].map((v) => <div key={v} className="grid justify-items-center gap-0.5"><div className="text-[0.7rem] font-bold leading-none text-white">{v}</div><div className="h-1 w-3/4 rounded-sm bg-white/50" /></div>)}
        </div>
      );
    case "faq":
      return (
        <div className={cn(frame, "grid content-center gap-1")} aria-hidden>
          {[0, 1, 2].map((i) => <div key={i} className="flex h-4 items-center justify-between rounded-sm border bg-background px-1.5"><div className={cn(bar, "h-1.5 w-2/3")} /><div className="text-[0.5rem] leading-none text-muted-foreground">+</div></div>)}
        </div>
      );
    case "cta":
      return (
        <div className={cn(frame, "grid place-items-center bg-info/70")} aria-hidden>
          <div className="grid justify-items-center gap-1.5"><div className="h-2 w-24 rounded-sm bg-white/80" /><div className="h-3 w-12 rounded-sm bg-white" /></div>
        </div>
      );
    case "contact":
      return (
        <div className={cn(frame, "grid grid-cols-2 gap-2")} aria-hidden>
          <div className="grid content-center gap-1"><div className={cn(bar, "h-1.5 w-3/4 bg-foreground/30")} /><div className={cn(bar, "h-1.5")} /><div className={cn(bar, "h-1.5 w-2/3")} /></div>
          <div className="grid content-center gap-1 rounded-sm border bg-background p-1"><div className="h-2 rounded-sm border" /><div className="h-2 rounded-sm border" /><div className="h-2 w-1/2 rounded-sm bg-info" /></div>
        </div>
      );
    case "booking":
      return (
        <div className={cn(frame, "grid content-center gap-1")} aria-hidden>
          <div className="grid grid-cols-5 gap-0.5">{Array.from({ length: 10 }, (_, i) => <div key={i} className={cn("h-3 rounded-sm border bg-background", i === 6 && "border-info bg-info/40")} />)}</div>
          <div className="h-2.5 w-1/3 rounded-sm bg-info" />
        </div>
      );
    default:
      return <div className={frame} aria-hidden />;
  }
}

/** The "Add a section" button at the end of the list. */
export function AddSectionButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-14 w-full items-center justify-center gap-2 rounded-lg border border-dashed text-label font-medium text-muted-foreground transition-colors hover:border-info hover:bg-info/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Plus className="size-4" aria-hidden /> Add a section
    </button>
  );
}
