import { cn } from "@/lib/utils";

/**
 * A ranked list with a thin bar under each label: one measure, values printed in text.
 * The bar only shows size; the number beside it carries the value.
 */
export function BarList({
  rows, empty, className,
}: {
  rows: { key: string; label: string; value: number; display?: string }[];
  empty: string;
  className?: string;
}) {
  if (rows.length === 0) return <p className="text-label text-muted-foreground">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className={cn("grid gap-2.5", className)}>
      {rows.map((r) => (
        <li key={r.key} className="grid gap-1">
          <div className="flex items-baseline justify-between gap-3 text-label">
            <span className="min-w-0 truncate" title={r.label}>{r.label}</span>
            <span className="shrink-0 tabular-nums">{r.display ?? r.value.toLocaleString("en-US")}</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted" aria-hidden="true">
            <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value > 0 ? 4 : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
