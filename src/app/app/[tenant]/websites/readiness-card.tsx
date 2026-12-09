import Link from "next/link";
import { ChevronRight, Circle, CircleCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { ReadinessItem } from "@/site-engine/readiness";

/** "Get your site ready": what's left before the site does its job, each linking to the fix. Hidden once all done. */
export function ReadinessCard({ base, items }: { base: string; items: ReadinessItem[] }) {
  const left = items.filter((i) => !i.done).length;
  if (left === 0) return null;
  const done = items.length - left;
  const homeId = items.find((i) => i.pageId)?.pageId;
  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Get your site ready</CardTitle>
          <span className="text-label text-muted-foreground">{done} of {items.length} done</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Website readiness" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done}>
          <div className="h-full rounded-full bg-highlight transition-[width]" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-1">
          {items.map((i) => {
            const pageId = i.pageId ?? homeId;
            const href = i.key === "publish" ? "#publish" : pageId ? `${base}/pages/${pageId}${i.tab && i.tab !== "sections" ? `?tab=${i.tab}` : ""}` : "#pages";
            return (
              <li key={i.key}>
                <Link href={href} className={cn("flex min-h-11 items-center gap-3 rounded-md px-2 py-1.5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring", i.done && "text-muted-foreground")}>
                  {i.done ? <CircleCheck className="size-5 shrink-0 text-success" aria-hidden /> : <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
                  <span className="grid min-w-0 flex-1">
                    <span className={cn("font-medium", i.done && "line-through decoration-muted-foreground/40")}>{i.label}<span className="sr-only">{i.done ? " (done)" : ""}</span></span>
                    {!i.done && <span className="text-caption text-muted-foreground">{i.hint}</span>}
                  </span>
                  {!i.done && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
