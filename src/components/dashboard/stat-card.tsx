import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import type { Metric } from "./types";

function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const w = 80;
  const h = 28;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 2 - ((v - min) / span) * (h - 4)] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn("h-7 w-20 overflow-visible", className)} aria-hidden>
      <path d={d} fill="none" stroke="var(--chart-1)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={2.5} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={1.5} />
    </svg>
  );
}

export function StatCard({ metric, className }: { metric: Metric; className?: string }) {
  const { trend, upIsGood } = metric;
  const good = trend === "flat" || trend === undefined ? null : (trend === "up") === (upIsGood ?? true);
  const TrendIcon = trend === "up" ? ArrowUpRight : trend === "down" ? ArrowDownRight : Minus;
  return (
    <Card className={cn("gap-0 p-4 lg:p-5", className)}>
      <p className="truncate text-label font-medium text-muted-foreground">{metric.label}</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="text-[1.75rem] font-semibold leading-none tracking-tight tabular">{metric.value}</p>
        {metric.spark && <Sparkline values={metric.spark} className="mb-0.5 hidden sm:block" />}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption">
        {metric.delta && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 font-medium",
              good === true && "text-success",
              good === false && "text-destructive",
              good === null && "text-foreground",
            )}
          >
            <TrendIcon className="size-3.5" aria-hidden />
            {metric.delta}
          </span>
        )}
        <span className="text-muted-foreground">{metric.context}</span>
      </div>
    </Card>
  );
}
