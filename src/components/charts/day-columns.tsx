"use client";

import { useState } from "react";
import { shortDay } from "@/lib/reports";
import { cn } from "@/lib/utils";

type Point = { day: string; value: number };

/**
 * One series per day as thin columns (one measure, one axis). Hovering or focusing the chart
 * shows the day and value; a table view below holds every number for screen readers and
 * anyone who prefers it.
 */
export function DayColumns({
  data, label, unit = "count", className,
}: {
  data: Point[];
  label: string;
  /** How to show values. A string, not a function, because server pages render this chart. */
  unit?: "count" | "money";
  className?: string;
}) {
  const format = unit === "money"
    ? (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`
    : (n: number) => n.toLocaleString("en-US");
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  const top = niceMax(max);
  const total = data.reduce((s, d) => s + d.value, 0);
  const shown = active != null ? data[active] : null;
  const ticks = data.length > 1 ? [0, Math.floor((data.length - 1) / 2), data.length - 1] : [0];

  return (
    <figure className={cn("grid gap-2", className)}>
      <div className="flex min-h-5 items-baseline justify-between gap-3 text-caption text-muted-foreground" aria-live="polite">
        <span>{shown ? `${shortDay(shown.day)}: ${format(shown.value)} ${label.toLowerCase()}` : `Hover a day to see its number.`}</span>
        <span className="tabular-nums">Highest day: {format(max)}</span>
      </div>
      <div className="relative h-40" aria-hidden="true">
        {/* Recessive grid: the top value and the baseline. */}
        <div className="absolute inset-x-0 top-0 border-t border-dashed border-[var(--chart-grid)]" />
        <span className="absolute -top-2 right-0 bg-card pl-1 text-caption leading-none text-muted-foreground tabular-nums">{format(top)}</span>
        <div className="absolute inset-x-0 bottom-0 border-t border-border-strong" />
        <div className="absolute inset-0 flex items-end gap-[2px]" onMouseLeave={() => setActive(null)}>
          {data.map((d, i) => (
            <div
              key={d.day}
              className="group flex h-full min-w-0 flex-1 items-end"
              onMouseEnter={() => setActive(i)}
            >
              <div
                className={cn("mx-auto w-full max-w-6 rounded-t-[4px] bg-[var(--chart-1)] transition-opacity", active != null && active !== i && "opacity-40")}
                style={{ height: top > 0 ? `${(d.value / top) * 100}%` : 0, minHeight: d.value > 0 ? 2 : 0 }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="relative h-4 text-caption text-muted-foreground" aria-hidden="true">
        {ticks.map((i, n) => (
          <span
            key={i}
            className={cn("absolute top-0 whitespace-nowrap", n === 0 ? "left-0" : n === ticks.length - 1 ? "right-0" : "-translate-x-1/2")}
            style={n > 0 && n < ticks.length - 1 ? { left: `${((i + 0.5) / data.length) * 100}%` } : undefined}
          >
            {shortDay(data[i].day)}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">{label} per day, {format(total)} in total.</figcaption>
      <details className="text-label">
        <summary className="cursor-pointer text-caption text-muted-foreground hover:text-foreground">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-y-auto rounded-md border">
          <table className="w-full text-label">
            <thead className="sticky top-0 bg-muted text-left">
              <tr><th className="px-3 py-1.5 font-semibold">Day</th><th className="px-3 py-1.5 text-right font-semibold">{label}</th></tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.day} className="border-t"><td className="px-3 py-1">{shortDay(d.day)}</td><td className="px-3 py-1 text-right tabular-nums">{format(d.value)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** A round number at or above the highest value, so the top gridline reads cleanly. */
function niceMax(n: number) {
  if (n <= 0) return 0;
  if (n <= 5) return Math.ceil(n);
  const step = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= n) return m * step;
  return 10 * step;
}
