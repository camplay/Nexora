"use client";

import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CommandMenu } from "./command-menu";
import { AskNexoraProvider } from "./ask-nexora";
import { WorkspaceStatusProvider } from "./workspace-status";
import { MobileTabBar } from "./mobile-tab-bar";
import type { NavGroup, NavItem } from "./nav-config";
import { ShellProvider, useIsDesktop, useShell } from "./shell-context";
import { SidebarContent } from "./sidebar";
import { Topbar } from "./topbar";
import type { ShellUser, ShellWorkspace } from "./types";

export interface AppShellProps {
  nav: NavGroup[];
  footerNav: NavItem[];
  /** Up to four items for the phone tab bar. */
  mobileTabs: NavItem[];
  workspace: ShellWorkspace;
  user: ShellUser;
  demo?: boolean;
  children: React.ReactNode;
}

/**
 * Responsive application frame.
 * - Phone (< md): top bar + slide-over navigation + bottom tab bar.
 * - Tablet (md – lg): icon rail.
 * - Laptop/desktop (lg+): full sidebar, collapsible to the rail (⌘\).
 */
export function AppShell(props: AppShellProps) {
  const slug = workspaceSlug(props);
  const frame = <ShellFrame {...props} />;
  return (
    <ShellProvider>
      <TooltipProvider>
        {slug ? (
          <WorkspaceStatusProvider slug={slug}>
            <AskNexoraProvider slug={slug}>{frame}</AskNexoraProvider>
          </WorkspaceStatusProvider>
        ) : (
          frame
        )}
      </TooltipProvider>
    </ShellProvider>
  );
}

/** The business slug for live features (search, counts), or undefined in admin and the design preview. */
function workspaceSlug({ demo, workspace }: Pick<AppShellProps, "demo" | "workspace">) {
  return !demo && workspace.basePath.startsWith("/app/") ? workspace.basePath.slice(5) : undefined;
}

function ShellFrame({ nav, footerNav, mobileTabs, workspace, user, demo, children }: AppShellProps) {
  const { collapsed, mobileOpen, setMobileOpen } = useShell();
  const isDesktop = useIsDesktop();
  const iconOnly = !isDesktop || collapsed;
  const items = [...nav.flatMap((g) => g.items), ...footerNav];
  // Customer search only in a real business workspace (not the admin console or design preview).
  const searchSlug = workspaceSlug({ demo, workspace });

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 hidden border-r border-sidebar-border/90 bg-sidebar shadow-[8px_0_32px_-28px_rgba(8,15,27,0.45)] transition-[width] duration-200 ease-(--ease-standard) md:block",
          iconOnly ? "w-16" : "w-64",
        )}
      >
        <SidebarContent
          nav={nav}
          footerNav={footerNav}
          workspace={workspace}
          user={user}
          iconOnly={iconOnly}
          showCollapseToggle
        />
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[85%] max-w-72 bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Move between sections of {workspace.name}</SheetDescription>
          <SidebarContent
            nav={nav}
            footerNav={footerNav}
            workspace={workspace}
            user={user}
            iconOnly={false}
            onNavigate={() => setMobileOpen(false)}
          />
        </SheetContent>
      </Sheet>

      <div
        className={cn(
          "flex min-h-dvh flex-col transition-[padding] duration-200 ease-(--ease-standard)",
          iconOnly ? "md:pl-16" : "md:pl-64",
        )}
      >
        <Topbar items={items} basePath={workspace.basePath} demo={demo} searchable={!!searchSlug} />
        <main id="main" className="flex-1 pb-20 md:pb-0">
          {children}
        </main>
      </div>

      <MobileTabBar items={mobileTabs} basePath={workspace.basePath} />
      <CommandMenu items={items} basePath={workspace.basePath} searchSlug={searchSlug} />
    </div>
  );
}
