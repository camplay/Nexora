import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireTenantRole } from "@/server/auth/tenant";
import { CampaignForm } from "../../forms";

export const metadata: Metadata = { title: "New campaign · Marketing" };

export default async function NewCampaignPage({ params }: PageProps<"/app/[tenant]/marketing/campaigns/new">) {
  const { tenant: slug } = await params;
  const ctx = await requireTenantRole(slug, "staff", { write: true }).catch(() => null);
  if (!ctx) notFound();
  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="New campaign"
        description="Next you'll add a tracked link for each place you share it."
        actions={<Button asChild variant="outline"><Link href={`/app/${slug}/marketing/campaigns`}>All campaigns</Link></Button>}
      />
      <Card><CardContent className="pt-6"><CampaignForm tenant={slug} /></CardContent></Card>
    </PageContainer>
  );
}
