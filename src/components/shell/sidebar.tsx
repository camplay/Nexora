"use client";

import Link from "next/link";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { NexoraLogo, NexoraMark } from "@/components/brand/logo";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Kbd } from "@/components/ui/kbd";
import type { NavGroup, NavItem } from "./nav-config";
import { SidebarNavLink } from "./nav-link";
import { useShell } from "./shell-context";
import type { ShellUser, ShellWorkspace } from "./types";
import { UserMenu } from "./user-menu";
import { WorkspaceBadge } from "./workspace-badge";

interface SidebarContentProps {
  nav: NavGroup[];
  footerNav: NavItem[];
  workspace: ShellWorkspace;
  user: ShellUser;
  iconOnly: boolean;
  onNavigate?: () => void;
  showCollapseToggle?: boolean;
}

export function SidebarContent({
  nav,
  footerNav,
  workspace,
  user,
  iconOnly,
  onNavigate,
  showCollapseToggle,
}: SidebarContentProps) {
  const { toggleCollapsed } = useShell();
  return (
    <div className="relative flex h-full flex-col bg-[linear-gradient(180deg,color-mix(in_oklab,var(--sidebar)_96%,var(--brand-teal)),var(--sidebar)_15rem)]">
      <div className={cn("flex h-[4.25rem] shrink-0 items-center justify-between border-b border-sidebar-border/70 px-4", iconOnly && "justify-center px-0")}>
        <Link
          href={workspace.basePath}
          onClick={onNavigate}
          className="rounded-md text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
        >
          {iconOnly ? <NexoraMark className="size-7" /> : <NexoraLogo className="h-6" />}
        </Link>
        {showCollapseToggle && !iconOnly && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleCollapsed}
                className="hidden rounded-md p-1.5 text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 lg:inline-flex"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="flex items-center gap-2">
              Collapse <Kbd className="border-white/15 bg-white/10 text-brand-cloud">⌘\</Kbd>
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className={cn("px-3 pb-3 pt-3", iconOnly && "flex justify-center px-0")}>
        <div className={cn("rounded-xl border border-sidebar-border/80 bg-background/45 p-2 shadow-xs", iconOnly && "border-0 p-0")}>
          <WorkspaceBadge workspace={workspace} iconOnly={iconOnly} />
        </div>
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-3">
        {nav.map((group, i) => (
          <div key={group.label ?? i} className={cn("flex flex-col gap-0.5", i > 0 && "mt-5", iconOnly && "items-center")}>
            {group.label &&
              (iconOnly ? (
                <span aria-hidden className="mb-1.5 h-px w-6 bg-sidebar-border" />
              ) : (
                <span className="mb-1 px-2.5 text-overline font-medium uppercase text-sidebar-muted">{group.label}</span>
              ))}
            {group.items.map((item) => (
              <SidebarNavLink
                key={item.segment}
                item={item}
                basePath={workspace.basePath}
                iconOnly={iconOnly}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        ))}
      </nav>

      <div className={cn("flex flex-col gap-1 border-t border-sidebar-border/80 bg-background/25 px-3 py-3", iconOnly && "items-center")}>
        {footerNav.map((item) => (
          <SidebarNavLink key={item.segment} item={item} basePath={workspace.basePath} iconOnly={iconOnly} onNavigate={onNavigate} />
        ))}
        {showCollapseToggle && iconOnly && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleCollapsed}
                className="hidden size-9 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 lg:inline-flex"
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen className="size-[18px]" strokeWidth={1.75} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Expand</TooltipContent>
          </Tooltip>
        )}
        <div className="mt-1.5">
          <UserMenu user={user} iconOnly={iconOnly} />
        </div>
      </div>
    </div>
  );
}
