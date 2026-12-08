import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadPublicSite } from "@/site-engine/data";
import { ManageAppointment } from "@/site-engine/manage-appointment";
import { SitePageView } from "@/site-engine/render";
import { parsePageSeo } from "@/site-engine/settings";
import { getManaged } from "@/server/integrations/booking";

/**
 * A customer's own appointment, reached from the link they got when booking. The secret in
 * the URL is the only key; the page is never indexed and never cached.
 */

export const metadata: Metadata = { title: "Your appointment", robots: { index: false, follow: false } };

async function Manage({ params }: { params: PageProps<"/sites/[key]/appointment/[token]">["params"] }) {
  const { key, token } = await params;
  const site = await loadPublicSite(key);
  if (!site) notFound();
  const appt = await getManaged(token);
  // The link only works on the website of the business it belongs to.
  if (!appt || appt.site_id !== site.id) notFound();
  const page = { path: "appointment", title: "Your appointment", seo: parsePageSeo({}), noindex: true, sections: [] };
  return (
    <SitePageView site={site} page={page}>
      <div className="mx-auto max-w-3xl px-5 py-16 sm:px-8">
        <h1 className="mb-8 font-[family-name:var(--site-font-heading)] text-3xl font-bold sm:text-4xl">Your appointment</h1>
        <ManageAppointment
          token={token}
          serviceName={appt.service_name}
          startsAt={appt.starts_at}
          status={appt.status}
          timezone={appt.timezone}
          businessName={appt.business_name}
          businessPhone={appt.business_phone}
          canChange={appt.can_change}
          canReschedule={appt.can_reschedule}
          cancelNoticeHours={Math.round((appt.cancel_notice_min / 60) * 10) / 10}
        />
      </div>
    </SitePageView>
  );
}

export default function Page({ params }: PageProps<"/sites/[key]/appointment/[token]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh" />}>
      <Manage params={params} />
    </Suspense>
  );
}
