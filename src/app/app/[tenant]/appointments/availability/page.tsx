import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatClock, formatDateLabel, timeValue, WEEKDAYS } from "@/lib/booking";
import { isoToDateInZone } from "@/lib/crm";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import * as booking from "@/server/services/booking";
import { AddHoursForm, BlockedForm, DeleteBlockedButton, DeleteHoursButton, SettingsForm, WeekHoursForm } from "../booking-forms";
import { AppointmentsTabs } from "../tabs";

export const metadata: Metadata = { title: "Booking hours" };

export default async function AvailabilityPage({ params }: PageProps<"/app/[tenant]/appointments/availability">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx || !roleAtLeast(ctx.role, "admin")) notFound();
  const editable = ctx.canWrite;
  const tz = ctx.tenant.timezone;
  const today = isoToDateInZone(new Date(), tz);
  const [hours, blocked, settings] = await Promise.all([
    booking.listHours(ctx.tenant.id),
    booking.listBlocked(ctx.tenant.id, today),
    booking.getSettings(ctx.tenant.id),
  ]);
  // Prefill "same hours" with the most common window.
  const first = hours[0];
  const days = [...new Set(hours.map((h) => h.weekday))];
  const rangeLabel = (b: { starts_on: string; ends_on: string }) =>
    b.starts_on === b.ends_on ? formatDateLabel(b.starts_on) : `${formatDateLabel(b.starts_on)} – ${formatDateLabel(b.ends_on)}`;

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader title="Appointments" description={`When customers can book online. Times are in ${tz.replace(/_/g, " ")}.`} />
      <AppointmentsTabs slug={slug} current="availability" isAdmin />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Booking hours</CardTitle>
            <CardDescription>Customers can pick a start time inside these hours. Your team can still book any free time.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            <ul className="grid gap-1">
              {WEEKDAYS.map((d) => {
                const windows = hours.filter((h) => h.weekday === d.n);
                return (
                  <li key={d.n} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3 border-b py-2 last:border-0">
                    <span className="text-label font-medium">{d.label}</span>
                    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      {windows.length === 0 && <span className="text-label text-muted-foreground">Closed</span>}
                      {windows.map((w) => {
                        const label = `${d.label} ${formatClock(w.start_time)} – ${formatClock(w.end_time)}`;
                        return (
                          <span key={w.id} className="inline-flex items-center gap-1 text-label tabular-nums">
                            {formatClock(w.start_time)} – {formatClock(w.end_time)}
                            {editable && <DeleteHoursButton slug={slug} hoursId={w.id} label={label} />}
                          </span>
                        );
                      })}
                    </span>
                  </li>
                );
              })}
            </ul>
            {editable && (
              <>
                <details className="rounded-lg border p-3" open={hours.length === 0}>
                  <summary className="cursor-pointer text-label font-medium">Same hours on several days</summary>
                  <div className="pt-4">
                    <WeekHoursForm slug={slug} days={days.length ? days : [1, 2, 3, 4, 5]} start={first ? timeValue(first.start_time) : "08:00"} end={first ? timeValue(first.end_time) : "17:00"} />
                  </div>
                </details>
                <details className="rounded-lg border p-3">
                  <summary className="cursor-pointer text-label font-medium">Add hours to one day</summary>
                  <p className="pt-2 text-caption text-muted-foreground">Add a second window for a split day, like 8–12 and 1–5.</p>
                  <div className="pt-3"><AddHoursForm slug={slug} /></div>
                </details>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Blocked dates</CardTitle>
            <CardDescription>Holidays, vacations or fully booked days. Nobody can book online on these dates.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            {blocked.length === 0 ? (
              <p className="text-label text-muted-foreground">No upcoming blocked dates.</p>
            ) : (
              <ul className="grid gap-1">
                {blocked.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 border-b py-2 last:border-0">
                    <span className="text-label font-medium">{rangeLabel(b)}</span>
                    {b.reason && <span className="min-w-0 flex-1 truncate text-label text-muted-foreground">{b.reason}</span>}
                    {editable && <span className="ml-auto"><DeleteBlockedButton slug={slug} blockedId={b.id} label={rangeLabel(b)} /></span>}
                  </li>
                ))}
              </ul>
            )}
            {editable && <BlockedForm slug={slug} />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Booking rules</CardTitle>
            <CardDescription>How far ahead and how last-minute customers can book or change online.</CardDescription>
          </CardHeader>
          <CardContent>{editable ? <SettingsForm slug={slug} settings={settings} /> : null}</CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
