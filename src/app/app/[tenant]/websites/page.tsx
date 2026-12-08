import type { Metadata } from "next";
import Link from "next/link";
import { Globe, ImageIcon } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { listDomains, listSites } from "@/server/services/sites";
import { CreateSiteForm } from "./forms";
import { liveUrl, previewUrl, SITE_STATUS } from "./urls";

export const metadata: Metadata = { title: "Websites" };

export default async function WebsitesPage({ params }: PageProps<"/app/[tenant]/websites">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) {
    return <SectionPlaceholder segment="websites" plannedFeatures={["live preview", "page management", "image library", "content editing", "domains", "publishing"]} />;
  }
  const editable = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const sites = await listSites(ctx.tenant.id);
  const domains = await Promise.all(sites.map((s) => listDomains(s.id)));

  return (
    <PageContainer>
      <PageHeader
        title="Websites"
        description="Build, preview and publish your business website."
        actions={roleAtLeast(ctx.role, "admin") ? <Button asChild variant="outline"><Link href={`/app/${slug}/websites/media`}><ImageIcon className="size-4" aria-hidden /> Image library</Link></Button> : undefined}
      />
      <div className="grid gap-6">
        {sites.length === 0 && !editable && (
          <EmptyState icon={Globe} title="No website yet" description="An owner or admin can create your website here." />
        )}
        {sites.map((s, i) => {
          const status = SITE_STATUS[s.status];
          return (
            <Card key={s.id}>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
                <div className="grid gap-1">
                  <CardTitle><Link href={`/app/${slug}/websites/${s.id}`} className="hover:underline">{s.name}</Link></CardTitle>
                  <CardDescription>{s.status === "live" ? liveUrl(s, domains[i]) : "Only you can see it until you publish."}</CardDescription>
                </div>
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button asChild><Link href={`/app/${slug}/websites/${s.id}`}>{editable ? "Edit website" : "View website"}</Link></Button>
                <Button asChild variant="outline"><a href={previewUrl(s.id)} target="_blank" rel="noreferrer">Preview draft</a></Button>
                {s.status === "live" && <Button asChild variant="outline"><a href={liveUrl(s, domains[i])} target="_blank" rel="noreferrer">Open live site</a></Button>}
              </CardContent>
            </Card>
          );
        })}
        {editable && sites.length === 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Create your website</CardTitle>
              <CardDescription>Pick a name and colors. You can change everything later.</CardDescription>
            </CardHeader>
            <CardContent>
              <CreateSiteForm slug={slug} defaultName={ctx.tenant.name} defaultSlug={ctx.tenant.slug} />
            </CardContent>
          </Card>
        )}
      </div>
    </PageContainer>
  );
}
