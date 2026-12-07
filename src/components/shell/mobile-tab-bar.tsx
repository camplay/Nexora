"use client";

import { NavIcon } from "./nav-icons";
import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavItem } from "./nav-config";
import { hrefFor, useIsActive } from "./nav-link";
import { useShell } from "./shell-context";

function TabLink({ item, basePath }: { item: NavItem; basePath: string }) {
  const active = useIsActive(basePath, item.segment);
  return (
    <Link
      href={hrefFor(basePath, item.segment)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-12 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium text-muted-foreground outline-none transition-colors focus-visible:bg-accent",
        active && "text-foreground",
      )}
    >
      <NavIcon name={item.icon} className={cn("size-5", active && "text-highlight-ink")} strokeWidth={1.75} />
      {item.label}
    </Link>
  );
}

/** Bottom navigation for phones: the four things owners do on the go, plus everything else. */
export function MobileTabBar({ items, basePath }: { items: NavItem[]; basePath: string }) {
  const { setMobileOpen } = useShell();
  return (
    <nav
      aria-label="Quick"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      {items.map((item) => (
        <TabLink key={item.segment} item={item} basePath={basePath} />
      ))}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="flex min-h-12 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium text-muted-foreground outline-none focus-visible:bg-accent"
      >
        <MoreHorizontal className="size-5" strokeWidth={1.75} />
        More
      </button>
    </nav>
  );
}
