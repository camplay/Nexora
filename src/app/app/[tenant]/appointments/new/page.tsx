import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isoToDateInZone } from "@/lib/crm";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import * as booking from "@/server/services/booking";
import * as crm from "@/server/services/crm";
import { AppointmentForm } from "../booking-forms";

export const metadata: Metadata = { title: "Book appointment" };

export default async function NewAppointmentPage({ params, searchParams }: PageProps<"/app/[tenant]/appointments/new">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx || !roleAtLeast(ctx.role, "staff") || !ctx.canWrite) notFound();
  const sp = await searchParams;
  const contactParam = typeof sp.contact === "string" && /^[0-9a-f-]{36}$/i.test(sp.contact) ? sp.contact : undefined;
  const [{ contacts }, services, members] = await Promise.all([
    crm.listContacts(ctx.tenant.id, { limit: 1000 }),
    booking.listServices(ctx.tenant.id),
    crm.listMembers(ctx.tenant.id),
  ]);
  const options = contacts.map((c) => ({ id: c.id, name: c.phone || c.email ? `${c.name} (${c.phone ?? c.email})` : c.name })).sort((a, b) => a.name.localeCompare(b.name));
  const base = `/app/${slug}/appointments`;
  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="Book appointment"
        description="For bookings taken by phone or in person. Website bookings appear on the calendar by themselves."
        actions={<Button asChild variant="ghost"><Link href={base}><ArrowLeft className="size-4" aria-hidden /> Appointments</Link></Button>}
      />
      <Card>
        <CardContent>
          {contacts.length === 0 ? (
            <p className="text-body">
              First <Link href={`/app/${slug}/contacts/new`} className="underline">add the customer to your contacts</Link>, then come back to book.
            </p>
          ) : (
            <AppointmentForm
              slug={slug}
              timeZone={ctx.tenant.timezone}
              contacts={options}
              services={services.map((s) => ({ id: s.id, name: s.name, duration_min: s.duration_min }))}
              members={members}
              defaultContactId={contactParam}
              defaultDate={isoToDateInZone(new Date(), ctx.tenant.timezone)}
            />
          )}
          {contacts.length > 0 && (
            <p className="mt-4 text-caption text-muted-foreground">
              New customer? <Link href={`/app/${slug}/contacts/new`} className="underline">Add them first</Link>.
            </p>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
