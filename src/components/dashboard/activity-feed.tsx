import Link from "next/link";
import { CalendarCheck, FileText, MessageSquare, Star, UserPen, UserPlus, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { ActivityItem, ActivityKind } from "./types";

const kindIcon: Record<ActivityKind, { icon: LucideIcon; className: string }> = {
  lead: { icon: UserPlus, className: "bg-highlight-subtle text-highlight-ink" },
  booking: { icon: CalendarCheck, className: "bg-info-subtle text-info-ink" },
  message: { icon: MessageSquare, className: "bg-muted text-foreground" },
  estimate: { icon: FileText, className: "bg-muted text-foreground" },
  review: { icon: Star, className: "bg-muted text-foreground" },
  contact: { icon: UserPen, className: "bg-muted text-foreground" },
};

export function ActivityFeed({ items, href }: { items: ActivityItem[]; href: string }) {
  return (
    <Card className="gap-0">
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>Leads, bookings and messages as they happen</CardDescription>
        <CardAction>
          <Button asChild variant="ghost" size="sm" className="-mr-2">
            <Link href={href}>View contacts</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="pt-4">
        <ol className="relative flex flex-col">
          {items.map((item, i) => {
            const { icon: Icon, className } = kindIcon[item.kind];
            return (
              <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
                {i < items.length - 1 && <span aria-hidden className="absolute left-[15px] top-8 bottom-1 w-px bg-border" />}
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", className)}>
                  <Icon className="size-4" strokeWidth={1.75} />
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-label font-medium">{item.title}</p>
                    <time className="shrink-0 text-caption text-muted-foreground">{item.time}</time>
                  </div>
                  <p className="mt-0.5 truncate text-label text-muted-foreground">{item.detail}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
