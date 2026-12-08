import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { requireTenantRole } from "@/server/auth/tenant";
import * as automations from "@/server/services/automations";
import { AutomationBuilder } from "../builder";

export const metadata: Metadata = { title: "New automation" };

export default async function NewAutomationPage({ params }: PageProps<"/app/[tenant]/automations/new">) {
  const { tenant: slug } = await params;
  const ctx = await requireTenantRole(slug, "admin", { write: true }).catch(() => null);
  if (!ctx) notFound();
  const options = await automations.builderOptions(ctx.tenant.id);
  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="New automation"
        description="It starts turned off. Turn it on when the wording looks right."
        actions={<Button asChild variant="outline"><Link href={`/app/${slug}/automations`}>All automations</Link></Button>}
      />
      <AutomationBuilder
        slug={slug}
        editable
        options={options}
        initial={{ name: "", trigger: "lead_created", filter: {}, steps: [{ type: "text", body: "Hi {first_name}, thanks for contacting {business}! " }] }}
      />
    </PageContainer>
  );
}
