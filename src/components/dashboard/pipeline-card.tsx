import Link from "next/link";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { PipelineStage } from "./types";

export function PipelineCard({ stages, href }: { stages: PipelineStage[]; href: string }) {
  const max = Math.max(...stages.map((s) => s.count), 1);
  const open = stages.filter((s) => !["Completed", "Lost"].includes(s.stage)).reduce((n, s) => n + s.count, 0);
  return (
    <Card className="gap-0">
      <CardHeader>
        <CardTitle>Lead pipeline</CardTitle>
        <CardDescription>
          <span className="font-medium text-foreground tabular">{open}</span> open leads
        </CardDescription>
        <CardAction>
          <Button asChild variant="ghost" size="sm" className="-mr-2">
            <Link href={href}>View pipeline</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-3">
          {stages.map((s) => (
            <li key={s.stage} className="grid grid-cols-[7.5rem_1fr_2rem] items-center gap-3 text-label">
              <span className="truncate text-muted-foreground">{s.stage}</span>
              <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                <span
                  className="block h-full rounded-full bg-chart-1"
                  style={{ width: `${Math.max((s.count / max) * 100, 4)}%`, opacity: s.stage === "Lost" ? 0.45 : 1 }}
                />
              </span>
              <span className="text-right font-medium tabular">{s.count}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
