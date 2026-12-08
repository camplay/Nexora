import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, Globe, MapPin, Plus } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { addDays, formatDateLabel, formatTimeInZone, STATUS_LABELS, weekStart, zonedToIso } from "@/lib/booking";
import { formatPhone, isoToDateInZone } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import * as booking from "@/server/services/booking";
import { AppointmentsTabs, STATUS_TONE } from "./tabs";

export const metadata: Metadata = { title: "Appointments" };

export default async function AppointmentsPage({ params, searchParams }: PageProps<"/app/[tenant]/appointments">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) {
    return <SectionPlaceholder segment="appointments" plannedFeatures={["calendar view", "appointment list", "booking details", "availability and buffers"]} />;
  }
  const sp = await searchParams;
  const tz = ctx.tenant.timezone;
  const today = isoToDateInZone(new Date(), tz);
  const requested = typeof sp.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : today;
  const start = weekStart(requested);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const isAdmin = roleAtLeast(ctx.role, "admin");
  const canBook = roleAtLeast(ctx.role, "staff") && ctx.canWrite;
  const base = `/app/${slug}/appointments`;

  const [appointments, services, hours] = await Promise.all([
    booking.listAppointments(ctx.tenant.id, zonedToIso(start, "00:00", tz)!, zonedToIso(addDays(start, 7), "00:00", tz)!),
    booking.listServices(ctx.tenant.id),
    booking.listHours(ctx.tenant.id),
  ]);
  const byDay = new Map<string, typeof appointments>();
  for (const a of appointments) {
    const d = isoToDateInZone(a.starts_at, tz);
    byDay.set(d, [...(byDay.get(d) ?? []), a]);
  }
  const scheduled = appointments.filter((a) => a.status === "scheduled").length;
  const needsSetup = services.filter((s) => s.is_bookable).length === 0 || hours.length === 0;
  const rangeLabel = `${formatDateLabel(start, { month: "short", day: "numeric" })} – ${formatDateLabel(addDays(start, 6), { month: "short", day: "numeric", year: "numeric" })}`;

  return (
    <PageContainer>
      <PageHeader
        title="Appointments"
        description="Your booked jobs, from the website and your team."
        actions={canBook ? <Button asChild><Link href={`${base}/new`}><Plus className="size-4" aria-hidden /> Book appointment</Link></Button> : undefined}
      />
      <AppointmentsTabs slug={slug} current="calendar" isAdmin={isAdmin} />

      {needsSetup && isAdmin && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Set up online booking</CardTitle>
            <CardDescription>Three steps and customers can book a time on your website.</CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-2 text-body">
              <li className={cn(services.some((s) => s.is_bookable) && "text-muted-foreground line-through")}>
                1. <Link href={`${base}/services`} className="underline">Add the services</Link> people can book, with how long each takes.
              </li>
              <li className={cn(hours.length > 0 && "text-muted-foreground line-through")}>
                2. <Link href={`${base}/availability`} className="underline">Set your booking hours</Link>.
              </li>
              <li>
                3. Add a <strong>Booking</strong> section to a page of your <Link href={`/app/${slug}/websites`} className="underline">website</Link> and publish.
              </li>
            </ol>
          </CardContent>
        </Card>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="icon"><Link href={`${base}?week=${addDays(start, -7)}`} aria-label="Previous week"><ChevronLeft className="size-4" aria-hidden /></Link></Button>
        <Button asChild variant="outline" size="icon"><Link href={`${base}?week=${addDays(start, 7)}`} aria-label="Next week"><ChevronRight className="size-4" aria-hidden /></Link></Button>
        {start !== weekStart(today) && <Button asChild variant="ghost"><Link href={base}>This week</Link></Button>}
        <h2 className="text-heading">{rangeLabel}</h2>
        <span className="text-label text-muted-foreground">{scheduled === 1 ? "1 scheduled" : `${scheduled} scheduled`}</span>
      </div>

      <ol className="grid gap-3">
        {days.map((d) => {
          const list = byDay.get(d) ?? [];
          const isToday = d === today;
          return (
            <li key={d}>
              <Card className={cn("gap-0 py-0", isToday && "border-highlight")}>
                <div className="flex items-center gap-2 border-b px-4 py-2.5">
                  <h3 className="text-label font-semibold">{formatDateLabel(d, { weekday: "long", month: "short", day: "numeric" })}</h3>
                  {isToday && <StatusBadge tone="active">Today</StatusBadge>}
                </div>
                {list.length === 0 ? (
                  <p className="px-4 py-3 text-label text-muted-foreground">Nothing booked.</p>
                ) : (
                  <ul className="divide-y">
                    {list.map((a) => (
                      <li key={a.id}>
                        <Link href={`${base}/${a.id}`} className="grid gap-1 px-4 py-3 transition-colors hover:bg-muted/50 sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:items-center sm:gap-4">
                          <span className={cn("text-label font-medium tabular-nums", a.status === "cancelled" && "text-muted-foreground line-through")}>
                            {formatTimeInZone(a.starts_at, tz)} – {formatTimeInZone(a.ends_at, tz)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{a.contact?.name ?? "Customer"} · {a.service_name}</span>
                            <span className="flex flex-wrap items-center gap-x-3 text-caption text-muted-foreground">
                              {a.contact?.phone && <span>{formatPhone(a.contact.phone)}</span>}
                              {(a.address || a.contact?.address) && (
                                <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="size-3" aria-hidden /><span className="truncate">{a.address || a.contact?.address}</span></span>
                              )}
                              {a.source === "website" && <span className="inline-flex items-center gap-1"><Globe className="size-3" aria-hidden /> Booked online</span>}
                            </span>
                          </span>
                          <StatusBadge tone={STATUS_TONE[a.status]}>{STATUS_LABELS[a.status]}</StatusBadge>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </li>
          );
        })}
      </ol>
      {appointments.length === 0 && !needsSetup && (
        <p className="mt-4 flex items-center gap-2 text-label text-muted-foreground">
          <CalendarDays className="size-4" aria-hidden /> No appointments this week.
        </p>
      )}
    </PageContainer>
  );
}
