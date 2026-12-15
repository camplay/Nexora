import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-label font-medium transition-[color,background-color,border-color,box-shadow,transform] duration-150 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:border-ring disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        /** Main action on a page. Navy in light mode, cloud in dark mode. */
        default: "bg-primary text-primary-foreground shadow-xs motion-safe:hover:-translate-y-px hover:bg-primary/88 hover:shadow-card",
        /** The single most important action in a flow (e.g. Publish). Use rarely. */
        highlight: "bg-highlight text-highlight-foreground shadow-xs motion-safe:hover:-translate-y-px hover:bg-highlight/88 hover:shadow-card",
        /** Secondary actions. */
        secondary: "bg-info text-white shadow-xs hover:bg-info/90",
        outline: "border border-border-strong/90 bg-card shadow-xs motion-safe:hover:-translate-y-px hover:bg-accent hover:text-accent-foreground hover:shadow-card",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        destructive: "bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90",
        link: "h-auto px-0 text-info-ink underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-8 px-3 text-caption",
        lg: "h-11 px-5 text-body",
        icon: "size-9",
        "icon-sm": "size-8",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
