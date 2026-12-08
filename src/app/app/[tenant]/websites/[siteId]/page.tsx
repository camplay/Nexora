import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getTenantContext } from "@/server/auth/tenant";
import { roleAtLeast } from "@/server/auth/roles";
import { getSite, listDomains, listPages } from "@/server/services/sites";
import { parseSettings } from "@/site-engine/settings";
import { parseTheme } from "@/site-engine/theme";
import { AddDomainForm, AddPageForm, DesignForm, DomainActions, PageRowActions, PublishControls, SiteSettingsForm } from "../forms";
import { liveUrl, previewUrl, SITE_STATUS } from "../urls";

export const metadata: Metadata = { title: "Website" };

export default async function SitePage({ params }: PageProps<"/app/[tenant]/websites/[siteId]">) {
  const { tenant: slug, siteId } = await params;
  const ctx = await getTenantContext(slug);
  const site = /^[0-9a-f-]{36}$/.test(siteId) ? await getSite(ctx.tenant.id, siteId) : null;
  if (!site) notFound();
  const [pages, domains] = await Promise.all([listPages(site.id), listDomains(site.id)]);
  const editable = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const status = SITE_STATUS[site.status];
  const designChanged = JSON.stringify(site.theme) !== JSON.stringify(site.published_theme) || JSON.stringify(site.settings) !== JSON.stringify(site.published_settings);
  const pending = pages.filter((p) => p.hasUnpublishedChanges).length;
  const live = liveUrl(site, domains);

  return (
    <PageContainer>
      <PageHeader
        title={site.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
            {site.status === "live" && <a href={live} target="_blank" rel="noreferrer" className="text-info-ink hover:underline">{live}</a>}
          </span>
        }
        actions={
          <>
            <Button asChild variant="outline"><Link href={`/app/${slug}/websites`}>All websites</Link></Button>
            <Button asChild variant="outline"><a href={previewUrl(site.id)} target="_blank" rel="noreferrer">Preview draft</a></Button>
          </>
        }
      />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Publish</CardTitle>
            <CardDescription>
              {site.status === "draft"
                ? "Your website is a private draft. Publishing makes it public at the link above."
                : pending || designChanged
                  ? `You have unpublished changes${pending ? ` on ${pending} page${pending === 1 ? "" : "s"}` : ""}${designChanged ? `${pending ? " and" : " to"} the design or settings` : ""}.`
                  : "Everything is published."}
            </CardDescription>
          </CardHeader>
          <CardContent><PublishControls slug={slug} siteId={site.id} status={site.status} editable={editable} /></CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Pages</CardTitle>
            <CardDescription>The order here is the order in your site menu.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Page</TableHead><TableHead>Address</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {pages.map((p, i) => (
                  <TableRow key={p.id}>
                    <TableCell><Link href={`/app/${slug}/websites/${site.id}/pages/${p.id}`} className="font-medium hover:underline">{p.title}</Link></TableCell>
                    <TableCell className="text-muted-foreground">/{p.path}</TableCell>
                    <TableCell>
                      {!p.published_version_id ? <StatusBadge>Never published</StatusBadge> : p.hasUnpublishedChanges ? <StatusBadge tone="warning">Unpublished changes</StatusBadge> : <StatusBadge tone="success">Published</StatusBadge>}
                      {!p.show_in_nav && <span className="ml-2 text-caption text-muted-foreground">Not in menu</span>}
                    </TableCell>
                    <TableCell>
                      <PageRowActions slug={slug} siteId={site.id} pageId={p.id} title={p.title} first={i === 0} last={i === pages.length - 1} isHome={p.path === ""} editable={editable} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {editable && <AddPageForm slug={slug} siteId={site.id} />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Design</CardTitle>
            <CardDescription>Colors, fonts and logo for the whole site.</CardDescription>
          </CardHeader>
          <CardContent><DesignForm slug={slug} siteId={site.id} theme={parseTheme(site.theme)} editable={editable} /></CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Site settings</CardTitle>
            <CardDescription>Header, footer and defaults for Google.</CardDescription>
          </CardHeader>
          <CardContent><SiteSettingsForm slug={slug} siteId={site.id} name={site.name} settings={parseSettings(site.settings)} editable={editable} /></CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Domains</CardTitle>
            <CardDescription>
              Until a domain is connected, your site lives at {`/sites/${site.slug}`} on Nexora.
              {ctx.profile.is_platform_admin ? " Connecting a domain also needs DNS and Vercel setup; automatic setup comes next." : " Nexora connects your own domain for you."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            {domains.length > 0 && (
              <Table>
                <TableHeader><TableRow><TableHead>Domain</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                <TableBody>
                  {domains.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="font-medium">{d.hostname}{d.is_primary && <span className="ml-2 text-caption text-muted-foreground">Main address</span>}</TableCell>
                      <TableCell><StatusBadge tone={d.status === "active" ? "success" : d.status === "failed" ? "danger" : "neutral"}>{d.status === "active" ? "Connected" : d.status === "failed" ? "Problem" : "Waiting for DNS"}</StatusBadge></TableCell>
                      <TableCell>{ctx.profile.is_platform_admin && ctx.canWrite && <DomainActions slug={slug} siteId={site.id} domainId={d.id} hostname={d.hostname} isPrimary={d.is_primary} />}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {ctx.profile.is_platform_admin && ctx.canWrite && <AddDomainForm slug={slug} siteId={site.id} />}
          </CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
