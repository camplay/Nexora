import * as React from "react";
import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-10 w-full min-w-0 rounded-xl border border-input/90 bg-card px-3.5 py-1 text-body shadow-xs transition-[color,box-shadow,border-color,background-color] outline-none",
        "placeholder:text-muted-foreground/80 selection:bg-highlight/30 file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-label file:font-medium",
        "focus-visible:border-ring focus-visible:bg-card focus-visible:ring-[3px] focus-visible:ring-ring/25",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
