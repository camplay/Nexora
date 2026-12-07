import Link from "next/link";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import type { Booking, BookingStatus } from "./types";

export const bookingStatus: Record<BookingStatus, { label: string; tone: StatusTone }> = {
  confirmed: { label: "Confirmed", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  rescheduled: { label: "Rescheduled", tone: "info" },
  cancelled: { label: "Cancelled", tone: "danger" },
  completed: { label: "Completed", tone: "neutral" },
};

export function BookingsCard({ bookings, href }: { bookings: Booking[]; href: string }) {
  return (
    <Card className="gap-0">
      <CardHeader>
        <CardTitle>Upcoming bookings</CardTitle>
        <CardDescription>Next on the calendar</CardDescription>
        <CardAction>
          <Button asChild variant="ghost" size="sm" className="-mr-2">
            <Link href={href}>Open calendar</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-2 pb-2 pt-3">
        <ul className="flex flex-col">
          {bookings.map((b) => (
            <li key={b.id} className="flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/60">
              <div className="flex w-[4.5rem] shrink-0 flex-col whitespace-nowrap leading-tight">
                <span className="text-label font-semibold tabular">{b.when}</span>
                <span className="truncate text-caption text-muted-foreground">{b.day}</span>
              </div>
              <span aria-hidden className="h-8 w-px shrink-0 bg-border" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-label font-medium">{b.customer}</p>
                <p className="truncate text-caption text-muted-foreground">{b.service}</p>
              </div>
              <StatusBadge tone={bookingStatus[b.status].tone}>{bookingStatus[b.status].label}</StatusBadge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
