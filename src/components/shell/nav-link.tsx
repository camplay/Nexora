"use client";

import { navIcons } from "./nav-icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { NavItem } from "./nav-config";
import { useNavBadge } from "./workspace-status";

export function hrefFor(basePath: string, segment: string) {
  return segment ? `${basePath}/${segment}` : basePath;
}

export function useIsActive(basePath: string, segment: string) {
  const pathname = usePathname();
  const href = hrefFor(basePath, segment);
  return segment ? pathname === href || pathname.startsWith(`${href}/`) : pathname === href;
}

export function SidebarNavLink({
  item,
  basePath,
  iconOnly,
  onNavigate,
}: {
  item: NavItem;
  basePath: string;
  /** Render as an icon rail entry with a tooltip. */
  iconOnly: boolean;
  onNavigate?: () => void;
}) {
  const active = useIsActive(basePath, item.segment);
  const badge = useNavBadge(item.segment);
  const Icon = navIcons[item.icon];
  const link = (
    <Link
      href={hrefFor(basePath, item.segment)}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group/nav relative flex h-10 items-center gap-3 rounded-xl px-2.5 text-label font-medium text-sidebar-foreground/90 outline-none transition-all duration-150",
        "hover:bg-sidebar-accent/80 hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40",
        active && "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--highlight)_18%,transparent)]",
        iconOnly && "w-9 justify-center px-0",
      )}
    >
      {active && (
        <span aria-hidden className="absolute -left-3 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-highlight shadow-[0_0_12px_color-mix(in_oklab,var(--highlight)_55%,transparent)]" />
      )}
      <Icon
        className={cn(
          "size-[18px] shrink-0 text-sidebar-muted transition-colors group-hover/nav:text-sidebar-accent-foreground",
          active && "text-highlight-ink",
        )}
        strokeWidth={1.75}
      />
      {!iconOnly && <span className="truncate">{item.label}</span>}
      {badge > 0 && (
        <span
          className={cn(
            "rounded-full bg-primary px-1.5 text-caption font-semibold leading-5 text-primary-foreground tabular-nums",
            iconOnly ? "absolute -top-1 -right-1 min-w-4 px-1 text-[10px] leading-4" : "ml-auto",
          )}
        >
          {badge > 99 ? "99+" : badge}
          <span className="sr-only"> waiting</span>
        </span>
      )}
    </Link>
  );

  if (!iconOnly) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}{badge > 0 ? ` (${badge})` : ""}</TooltipContent>
    </Tooltip>
  );
}
