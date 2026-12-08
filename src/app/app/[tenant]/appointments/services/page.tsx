import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDuration } from "@/lib/booking";
import { formatMoney } from "@/lib/crm";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import * as booking from "@/server/services/booking";
import { ServiceForm, ServiceRowActions } from "../booking-forms";
import { AppointmentsTabs } from "../tabs";

export const metadata: Metadata = { title: "Services" };

export default async function ServicesPage({ params }: PageProps<"/app/[tenant]/appointments/services">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) notFound();
  const isAdmin = roleAtLeast(ctx.role, "admin");
  const editable = isAdmin && ctx.canWrite;
  const services = await booking.listServices(ctx.tenant.id);
  return (
    <PageContainer className="max-w-4xl">
      <PageHeader title="Appointments" description="The jobs customers can book, how long each takes, and the time to keep free around it." />
      <AppointmentsTabs slug={slug} current="services" isAdmin={isAdmin} />
      <div className="grid gap-6">
        {services.length === 0 && (
          <p className="text-body text-muted-foreground">No services yet.{editable ? " Add your first one below." : " An admin can add them."}</p>
        )}
        {services.map((s, i) => (
          <Card key={s.id}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
              <div className="grid gap-1">
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {s.name}
                  {!s.is_bookable && <StatusBadge>Not bookable online</StatusBadge>}
                </CardTitle>
                <CardDescription>
                  {formatDuration(s.duration_min)}
                  {s.buffer_before_min > 0 && ` · ${s.buffer_before_min} min before`}
                  {s.buffer_after_min > 0 && ` · ${s.buffer_after_min} min after`}
                  {s.price_cents != null && ` · ${formatMoney(s.price_cents)}`}
                </CardDescription>
              </div>
              {editable && <ServiceRowActions slug={slug} service={s} first={i === 0} last={i === services.length - 1} />}
            </CardHeader>
            {editable && (
              <CardContent>
                <details>
                  <summary className="cursor-pointer text-label font-medium">Edit</summary>
                  <div className="pt-4"><ServiceForm key={`${s.id}-${s.name}-${s.duration_min}`} slug={slug} service={s} /></div>
                </details>
              </CardContent>
            )}
          </Card>
        ))}
        {editable && (
          <Card>
            <CardHeader>
              <CardTitle>Add a service</CardTitle>
              <CardDescription>Time before and after is kept free on your calendar for travel, setup or cleanup. Customers don’t see it.</CardDescription>
            </CardHeader>
            <CardContent><ServiceForm slug={slug} /></CardContent>
          </Card>
        )}
      </div>
    </PageContainer>
  );
}
