import { cn } from "@/lib/utils";
import type { ShellWorkspace } from "./types";

export function WorkspaceBadge({ workspace, iconOnly }: { workspace: ShellWorkspace; iconOnly?: boolean }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", iconOnly && "justify-center")}>
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-slate text-caption font-semibold text-brand-cloud ring-1 ring-inset ring-white/10"
      >
        {workspace.initials}
      </span>
      {!iconOnly && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-label font-semibold text-sidebar-accent-foreground">{workspace.name}</span>
          {workspace.subtitle && <span className="block truncate text-caption text-sidebar-muted">{workspace.subtitle}</span>}
        </span>
      )}
    </div>
  );
}
