"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bell, CalendarCheck, Globe, Loader2, MessageSquare, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { shortAge, type NotificationKind } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import type { NotificationRow } from "@/server/services/notifications";
import { markNotificationReadAction, notificationsAction } from "./status-actions";
import { useWorkspaceStatus } from "./workspace-status";

const ICON: Record<NotificationKind, React.ComponentType<{ className?: string }>> = {
  lead: Globe,
  text: MessageSquare,
  booking: CalendarCheck,
  approval: Sparkles,
  automation_failed: TriangleAlert,
};

/** Bell in the top bar: unread count, the latest 20, mark read. Loads the list when opened. */
export function NotificationBell() {
  const status = useWorkspaceStatus();
  const router = useRouter();
  const [items, setItems] = React.useState<NotificationRow[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  if (!status) return null;
  const { slug, counts, refresh } = status;
  const unread = counts?.notifications ?? 0;

  const load = () => {
    setLoading(true);
    notificationsAction(slug).then(setItems).catch(() => setItems([])).finally(() => setLoading(false));
  };
  const open = async (n: NotificationRow) => {
    if (!n.read_at) await markNotificationReadAction(slug, n.id).catch(() => undefined);
    refresh();
    router.push(n.href);
  };
  const markAll = async () => {
    await markNotificationReadAction(slug, null).catch(() => undefined);
    setItems((list) => list?.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })) ?? null);
    refresh();
  };

  return (
    <DropdownMenu onOpenChange={(o) => { if (o) load(); }}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
          <Bell />
          {unread > 0 && (
            <span aria-hidden className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground tabular-nums">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <DropdownMenuLabel className="p-0 text-label font-semibold">Notifications</DropdownMenuLabel>
          {unread > 0 && (
            <button type="button" onClick={markAll} className="rounded-sm text-caption font-medium text-info-ink hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none">
              Mark all read
            </button>
          )}
        </div>
        <DropdownMenuSeparator className="mx-0 my-0" />
        <div className="max-h-[min(28rem,70vh)] overflow-y-auto p-1">
          {loading && !items && (
            <p className="flex items-center gap-2 px-3 py-6 text-label text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading…</p>
          )}
          {items && items.length === 0 && (
            <p className="px-3 py-6 text-center text-label text-muted-foreground">Nothing yet. New website messages, texts, bookings and AI approvals show up here.</p>
          )}
          {items?.map((n) => {
            const Icon = ICON[n.kind] ?? Bell;
            return (
              <DropdownMenuItem key={n.id} onSelect={() => void open(n)} className="items-start gap-3 px-3 py-2.5">
                <Icon className={cn("mt-0.5 size-4 shrink-0", n.read_at ? "text-muted-foreground" : "text-highlight-ink")} />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className={cn("truncate text-label", !n.read_at && "font-semibold")}>{n.title}</span>
                  {n.body && <span className="line-clamp-2 text-caption text-muted-foreground">{n.body}</span>}
                </span>
                <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{shortAge(n.created_at)}</span>
                {!n.read_at && <span className="sr-only">Unread</span>}
              </DropdownMenuItem>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
