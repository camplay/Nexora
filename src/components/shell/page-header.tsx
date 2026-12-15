import { cn } from "@/lib/utils";

export function PageContainer({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("mx-auto w-full max-w-[96rem] px-4 py-6 md:px-7 lg:px-9 lg:py-8", className)} {...props} />;
}

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between lg:mb-9", className)}>
      <div className="min-w-0">
        <h1 className="text-title font-semibold tracking-[-0.035em] md:text-display">{title}</h1>
        {description && <p className="mt-1.5 text-body text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong/75 bg-card/65 px-6 py-16 text-center shadow-xs",
        className,
      )}
    >
      {Icon && (
        <span className="mb-4 flex size-12 items-center justify-center rounded-2xl border border-border/80 bg-muted/70 shadow-xs">
          <Icon className="size-5 text-muted-foreground" strokeWidth={1.75} />
        </span>
      )}
      <h2 className="text-body font-semibold">{title}</h2>
      {description && <p className="mt-1 max-w-sm text-label text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
