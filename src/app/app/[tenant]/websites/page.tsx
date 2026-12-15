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
import { getBusinessForSite, listDomains, listSites } from "@/server/services/sites";
import { canUseSiteBuilder } from "@/server/services/ai";
import { AiSiteForm } from "./ai-site-form";
import { CreateSiteForm } from "./forms";
import { suggestTemplate } from "@/site-engine/templates";
import { liveUrl, previewUrl, SITE_STATUS } from "./urls";

export const metadata: Metadata = { title: "Websites" };

// "Build my site with AI" is a Server Action on this page and can take a couple of minutes.
export const maxDuration = 300;

export default async function WebsitesPage({ params, searchParams }: PageProps<"/app/[tenant]/websites">) {
  const [{ tenant: slug }, sp] = await Promise.all([params, searchParams]);
  const deleted = sp.deleted === "1";
  const stuck = typeof sp.stuck === "string" ? sp.stuck.split(",").filter(Boolean) : [];
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) {
    return <SectionPlaceholder segment="websites" plannedFeatures={["live preview", "page management", "image library", "content editing", "domains", "publishing"]} />;
  }
  const editable = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const sites = await listSites(ctx.tenant.id);
  const domains = await Promise.all(sites.map((s) => listDomains(s.id)));
  const aiBuilder = editable && canUseSiteBuilder(ctx);
  const business = aiBuilder || (editable && sites.length === 0) ? await getBusinessForSite(ctx.tenant.id) : null;
  const aiForm = aiBuilder && business && (
    <AiSiteForm slug={slug} defaultName={ctx.tenant.name} defaultSlug={sites.length ? `${ctx.tenant.slug}-ai` : ctx.tenant.slug} serviceArea={(business.service_area ?? []).join(", ")} />
  );

  return (
    <PageContainer>
      <PageHeader
        title="Websites"
        description="Build, preview and publish your business website."
        actions={roleAtLeast(ctx.role, "admin") ? <Button asChild variant="outline"><Link href={`/app/${slug}/websites/media`}><ImageIcon className="size-4" aria-hidden /> Image library</Link></Button> : undefined}
      />
      <div className="grid gap-6">
        {deleted && (
          <p role="status" className="rounded-lg border bg-card p-4 text-body">
            Website deleted.
            {stuck.length > 0 && ` ${stuck.join(", ")} ${stuck.length === 1 ? "is" : "are"} still listed in Vercel; remove ${stuck.length === 1 ? "it" : "them"} there under Project Settings, Domains.`}
          </p>
        )}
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
        {aiForm && sites.length === 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Build your website with AI</CardTitle>
              <CardDescription>Answer a few questions and get a complete draft site in about two minutes. Or start from the simple template below.</CardDescription>
            </CardHeader>
            <CardContent>{aiForm}</CardContent>
          </Card>
        )}
        {aiForm && sites.length > 0 && (
          <Card>
            <details className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 px-6 py-4 font-medium [&::-webkit-details-marker]:hidden">
                Build another draft site with AI
                <span className="text-caption text-muted-foreground group-open:hidden">Writes a new draft; your current site is untouched</span>
              </summary>
              <CardContent className="border-t pt-6">{aiForm}</CardContent>
            </details>
          </Card>
        )}
        {editable && sites.length === 0 && (
          <Card>
            <CardHeader>
              <CardTitle>{aiForm ? "Or start from a ready-made layout" : "Create your website"}</CardTitle>
              <CardDescription>Pick your kind of business and we&apos;ll set up the pages for you. You can change everything later.</CardDescription>
            </CardHeader>
            <CardContent>
              <CreateSiteForm slug={slug} defaultName={ctx.tenant.name} defaultSlug={ctx.tenant.slug} suggested={suggestTemplate(business?.industry)} />
            </CardContent>
          </Card>
        )}
      </div>
    </PageContainer>
  );
}
