import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail, MapPin, MessageSquare, Phone } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDuration, formatLongDay, formatTimeInZone, STATUS_LABELS } from "@/lib/booking";
import { formatDateTime, formatPhone, isoToDateInZone } from "@/lib/crm";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import * as booking from "@/server/services/booking";
import * as crm from "@/server/services/crm";
import { AppointmentForm, DeleteAppointmentButton, StatusActions } from "../booking-forms";
import { STATUS_TONE } from "../tabs";

export const metadata: Metadata = { title: "Appointment" };

export default async function AppointmentPage({ params }: PageProps<"/app/[tenant]/appointments/[appointmentId]">) {
  const { tenant: slug, appointmentId } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx || !/^[0-9a-f-]{36}$/i.test(appointmentId)) notFound();
  const a = await booking.getAppointment(ctx.tenant.id, appointmentId);
  if (!a) notFound();
  const tz = ctx.tenant.timezone;
  const canEdit = roleAtLeast(ctx.role, "staff") && ctx.canWrite;
  const isAdmin = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const [services, members] = await Promise.all([
    canEdit ? booking.listServices(ctx.tenant.id) : Promise.resolve([]),
    crm.listMembers(ctx.tenant.id),
  ]);
  const assignee = a.assigned_to ? members.find((m) => m.id === a.assigned_to)?.name : null;
  const minutes = Math.round((new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 60_000);
  const address = a.address || a.contact?.address;
  const now = new Date();
  const contactHref = `/app/${slug}/contacts/${a.contact_id}`;

  return (
    <PageContainer className="max-w-5xl">
      <PageHeader
        title={a.service_name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{formatLongDay(a.starts_at, tz)}, {formatTimeInZone(a.starts_at, tz)} – {formatTimeInZone(a.ends_at, tz)}</span>
            <StatusBadge tone={STATUS_TONE[a.status]}>{STATUS_LABELS[a.status]}</StatusBadge>
          </span>
        }
        actions={
          <Button asChild variant="ghost">
            <Link href={`/app/${slug}/appointments?week=${isoToDateInZone(a.starts_at, tz)}`}><ArrowLeft className="size-4" aria-hidden /> Calendar</Link>
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 content-start gap-6">
          {canEdit && (
            <Card>
              <CardHeader><CardTitle>Status</CardTitle></CardHeader>
              <CardContent>
                <StatusActions slug={slug} appointmentId={a.id} contactId={a.contact_id} status={a.status} />
                {a.status === "cancelled" && a.cancel_reason && <p className="mt-3 text-label text-muted-foreground">Reason: {a.cancel_reason}</p>}
              </CardContent>
            </Card>
          )}
          {a.customer_notes && (
            <Card>
              <CardHeader><CardTitle>Customer’s note</CardTitle></CardHeader>
              <CardContent><p className="whitespace-pre-wrap break-words">{a.customer_notes}</p></CardContent>
            </Card>
          )}
          {canEdit ? (
            <Card>
              <CardHeader>
                <CardTitle>Change appointment</CardTitle>
                <CardDescription>Move it, change the job, or add notes for your team.</CardDescription>
              </CardHeader>
              <CardContent>
                <AppointmentForm
                  slug={slug}
                  timeZone={tz}
                  contacts={[]}
                  services={services.map((s) => ({ id: s.id, name: s.name, duration_min: s.duration_min }))}
                  members={members}
                  appointment={a}
                  defaultDate={isoToDateInZone(a.starts_at, tz)}
                />
              </CardContent>
            </Card>
          ) : (
            a.notes && (
              <Card>
                <CardHeader><CardTitle>Notes</CardTitle></CardHeader>
                <CardContent><p className="whitespace-pre-wrap break-words">{a.notes}</p></CardContent>
              </Card>
            )
          )}
        </div>
        <div className="grid min-w-0 content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle><Link href={contactHref} className="hover:underline">{a.contact?.name ?? "Customer"}</Link></CardTitle>
              <CardDescription>{a.source === "website" ? "Booked on your website" : "Booked by your team"}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-label">
              {a.contact?.phone && (
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline" size="sm"><a href={`tel:${a.contact.phone}`}><Phone className="size-4" aria-hidden /> {formatPhone(a.contact.phone)}</a></Button>
                  <Button asChild variant="outline" size="sm"><Link href={`/app/${slug}/conversations?phone=${encodeURIComponent(a.contact.phone)}`}><MessageSquare className="size-4" aria-hidden /> Text</Link></Button>
                </div>
              )}
              {a.contact?.email && (
                <Button asChild variant="outline" size="sm" className="w-fit"><a href={`mailto:${a.contact.email}`}><Mail className="size-4" aria-hidden /> {a.contact.email}</a></Button>
              )}
              {address && (
                <a href={`https://maps.google.com/?q=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer" className="flex items-start gap-2 underline-offset-4 hover:underline">
                  <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> {address}
                </a>
              )}
              <dl className="grid grid-cols-2 gap-2 border-t pt-3">
                <div><dt className="text-caption text-muted-foreground">Length</dt><dd>{formatDuration(minutes)}</dd></div>
                {assignee && <div><dt className="text-caption text-muted-foreground">Assigned to</dt><dd>{assignee}</dd></div>}
                <div><dt className="text-caption text-muted-foreground">Text updates</dt><dd>{a.sms_opt_in ? "Yes" : "Not agreed"}</dd></div>
                <div><dt className="text-caption text-muted-foreground">Booked</dt><dd>{formatDateTime(a.created_at, tz, now)}</dd></div>
              </dl>
              <Link href={contactHref} className="text-info-ink underline-offset-4 hover:underline">Open contact and timeline</Link>
            </CardContent>
          </Card>
          {isAdmin && (
            <Card>
              <CardHeader>
                <CardTitle>Delete appointment</CardTitle>
                <CardDescription>Only for mistakes. Cancelling keeps a record.</CardDescription>
              </CardHeader>
              <CardContent><DeleteAppointmentButton slug={slug} appointmentId={a.id} contactId={a.contact_id} /></CardContent>
            </Card>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
