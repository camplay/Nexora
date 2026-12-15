import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * The two link-based switchers used across the app. Server-safe (no hooks): the caller says
 * which item is current. Use SectionTabs for sub-pages of an area, SegmentedLinks for a small
 * set of views of the same page (like a period).
 */

export type LinkTab = { key: string; label: React.ReactNode; href: string; badge?: number };

const focus = "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40";

/** Underlined tabs under a page header, scrolling sideways on small screens. */
export function SectionTabs({ label, items, current, className }: { label: string; items: LinkTab[]; current: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-border/80 px-1", className)}>
      {items.map((t) => {
        const active = t.key === current;
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-11 shrink-0 items-center gap-2 rounded-t-lg border-b-2 px-3.5 text-label font-medium whitespace-nowrap transition-colors",
              focus,
              active ? "border-highlight text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {t.badge ? <span className="rounded-full bg-primary px-1.5 text-caption font-semibold text-primary-foreground tabular-nums">{t.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** A compact group of links where exactly one is selected, such as "7 days / 30 days / 90 days". */
export function SegmentedLinks({ label, items, current, className }: { label: string; items: LinkTab[]; current: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("inline-flex gap-0.5 rounded-xl border border-border/80 bg-muted/65 p-1 shadow-xs", className)}>
      {items.map((t) => {
        const active = t.key === current;
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-label font-medium whitespace-nowrap transition-colors",
              focus,
              active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
