"use client";

import { usePathname } from "next/navigation";
import { Menu, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { NavItem } from "./nav-config";
import { useShell } from "./shell-context";
import { AskNexoraButton } from "./ask-nexora";
import { NotificationBell } from "./notification-bell";
import { ThemeToggle } from "./theme-toggle";

export function Topbar({ items, basePath, demo, searchable }: { items: NavItem[]; basePath: string; demo?: boolean; searchable?: boolean }) {
  const { setMobileOpen, setCommandOpen } = useShell();
  const pathname = usePathname();
  const segment = pathname.slice(basePath.length).split("/")[1] ?? "";
  const current = items.find((i) => i.segment === segment);

  return (
    <header className="sticky top-0 z-30 flex h-[4.25rem] shrink-0 items-center gap-3 border-b border-border/80 bg-background/80 px-4 shadow-[0_5px_24px_-24px_rgba(8,15,27,0.55)] backdrop-blur-xl supports-[backdrop-filter]:bg-background/70 md:px-7">
      <Button variant="ghost" size="icon-sm" className="-ml-1.5 md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
        <Menu />
      </Button>
      <div className="flex min-w-0 items-center gap-2">
        <span className="truncate text-body font-semibold tracking-[-0.02em]">{current?.label ?? "Overview"}</span>
        {demo && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="info" tabIndex={0}>
                Demo data
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-60">
              Sample records for design review. Hidden in production and replaced by live data.
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="hidden h-9 w-56 items-center gap-2 rounded-xl border border-border/90 bg-card/85 px-3 text-label text-muted-foreground shadow-xs transition-all hover:border-border-strong hover:bg-card focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 sm:flex lg:w-72"
        >
          <Search className="size-4" />
          <span>{searchable ? "Search…" : "Jump to…"}</span>
          <Kbd className="ml-auto">⌘K</Kbd>
        </button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="sm:hidden"
          onClick={() => setCommandOpen(true)}
          aria-label={searchable ? "Search" : "Jump to a section"}
        >
          <Search />
        </Button>
        {searchable && <AskNexoraButton />}
        {searchable && <NotificationBell />}
        <ThemeToggle />
      </div>
    </header>
  );
}
