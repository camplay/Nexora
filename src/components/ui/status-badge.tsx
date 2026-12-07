import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Status indicator. Always a dot + text label, never color alone.
 * Tones are reserved for state and are not reused as chart series colors.
 */
export type StatusTone = "neutral" | "active" | "info" | "success" | "warning" | "danger";

const tones: Record<StatusTone, { wrap: string; dot: string }> = {
  neutral: { wrap: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/70" },
  active: { wrap: "bg-highlight-subtle text-highlight-ink", dot: "bg-highlight" },
  info: { wrap: "bg-info-subtle text-info-ink", dot: "bg-info" },
  success: { wrap: "bg-success-subtle text-success", dot: "bg-success" },
  warning: { wrap: "bg-warning-subtle text-warning", dot: "bg-warning" },
  danger: { wrap: "bg-destructive-subtle text-destructive", dot: "bg-destructive" },
};

function StatusBadge({
  tone = "neutral",
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { tone?: StatusTone }) {
  return (
    <span
      data-slot="status-badge"
      className={cn(
        "inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-medium",
        tones[tone].wrap,
        className,
      )}
      {...props}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", tones[tone].dot)} />
      {children}
    </span>
  );
}

export { StatusBadge };
