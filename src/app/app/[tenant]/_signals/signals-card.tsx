import Link from "next/link";
import { AlertTriangle, CalendarX, MessageSquare, TrendingDown, UserRoundSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Signal, SignalKind } from "@/lib/signals";
import { DismissSignalButton } from "./dismiss-button";

const ICON: Record<SignalKind, React.ComponentType<{ className?: string }>> = {
  uncontacted_lead: UserRoundSearch,
  waiting_text: MessageSquare,
  missed_appointment: CalendarX,
  automation_failing: AlertTriangle,
  leads_down: TrendingDown,
};

/** "Needs a look": work that is slipping, found by simple rules. Hidden when there is none. */
export function SignalsCard({ slug, signals, more }: { slug: string; signals: Signal[]; more: number }) {
  if (signals.length === 0) return null;
  const base = `/app/${slug}`;
  return (
    <Card className="border-warning/40">
      <CardHeader>
        <CardTitle>Needs a look</CardTitle>
        <CardDescription>
          Things that may be slipping, spotted from your records. “Not today” hides one until tomorrow.
          {more > 0 && ` ${more} more after these.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2">
          {signals.map((s) => {
            const Icon = ICON[s.kind];
            return (
              <li key={s.key} className="flex flex-wrap items-start gap-3 rounded-lg border p-3 sm:flex-nowrap">
                <Icon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-label font-medium">{s.title}</p>
                  <p className="text-caption text-muted-foreground">{s.detail}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1 max-sm:w-full max-sm:justify-end">
                  <DismissSignalButton slug={slug} signalKey={s.key} title={s.title} />
                  <Button asChild size="sm" variant="outline"><Link href={`${base}${s.path}`}>{s.action}</Link></Button>
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
