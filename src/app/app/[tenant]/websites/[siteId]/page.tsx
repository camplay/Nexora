import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getTenantContext } from "@/server/auth/tenant";
import { canPublish, editAccess } from "@/lib/site-editing";
import { getSite, listDomains, listPages, type DomainDetail } from "@/server/services/sites";
import { vercelDomainsConfigured } from "@/server/services/vercel-domains";
import { parseSettings } from "@/site-engine/settings";
import { FONT_CHOICES, parseTheme } from "@/site-engine/theme";
import { siteReadiness } from "@/site-engine/readiness";
import { ReadinessCard } from "../readiness-card";
import { AddDomainForm, AddPageForm, CustomDesignForm, DeleteSiteForm, DomainActions, PageRowActions, PublishControls, SiteEditingControl, SiteSettingsForm } from "../forms";
import { liveUrl, previewUrl, SITE_STATUS } from "../urls";

export const metadata: Metadata = { title: "Website" };

export default async function SitePage({ params }: PageProps<"/app/[tenant]/websites/[siteId]">) {
  const { tenant: slug, siteId } = await params;
  const ctx = await getTenantContext(slug);
  const site = /^[0-9a-f-]{36}$/.test(siteId) ? await getSite(ctx.tenant.id, siteId) : null;
  if (!site) notFound();
  const [pages, domains] = await Promise.all([listPages(site.id), listDomains(site.id)]);
  const access = editAccess({ role: ctx.role, isPlatformAdmin: ctx.profile.is_platform_admin, canWrite: ctx.canWrite, siteEditing: site.editing });
  // Owners and admins publish and edit settings; pages, page order and design need full access.
  const editable = canPublish({ role: ctx.role, isPlatformAdmin: ctx.profile.is_platform_admin, canWrite: ctx.canWrite });
  const structure = access === "full";
  const status = SITE_STATUS[site.status];
  const designChanged = JSON.stringify(site.theme) !== JSON.stringify(site.published_theme) || JSON.stringify(site.settings) !== JSON.stringify(site.published_settings);
  const pending = pages.filter((p) => p.hasUnpublishedChanges).length;
  const live = liveUrl(site, domains);
  const theme = parseTheme(site.theme);
  const firstPage = pages.find((p) => p.path === "") ?? pages[0];

  return (
    <PageContainer>
      <PageHeader
        title={site.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
            {site.status === "live" && <a href={live} target="_blank" rel="noreferrer" className="break-all text-info-ink hover:underline">{live}</a>}
          </span>
        }
        actions={
          <>
            <Button asChild variant="outline"><Link href={`/app/${slug}/websites`}>All websites</Link></Button>
            <Button asChild variant="outline"><a href={previewUrl(site.id)} target="_blank" rel="noreferrer">Preview draft</a></Button>
            {firstPage && access !== "none" && <Button asChild><Link href={`/app/${slug}/websites/${site.id}/pages/${firstPage.id}`}>Edit pages</Link></Button>}
          </>
        }
      />
      <nav aria-label="Website sections" className="-mx-4 mb-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <ul className="flex gap-2 whitespace-nowrap">
          {[["publish", "Publish"], ["pages", "Pages"], ["design", "Design"], ["settings", "Settings"], ["domains", "Domains"]].map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="inline-flex h-8 items-center rounded-full border bg-card px-3 text-label font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">{label}</a></li>
          ))}
        </ul>
      </nav>
      <div className="grid grid-cols-1 gap-6">
        {structure && editable && <ReadinessCard base={`/app/${slug}/websites/${site.id}`} items={siteReadiness({ status: site.status, theme, settings: parseSettings(site.settings) }, pages)} />}
        <Card id="publish" className="scroll-mt-20">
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

        <Card id="pages" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>Pages</CardTitle>
            <CardDescription>
              {structure ? "Open a page to edit it with a live preview. The order here is the order in your site menu." : "Open a page to change its words and photos. Nexora manages the page list and layout of this website."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            <Table stack>
              <TableHeader>
                <TableRow><TableHead>Page</TableHead><TableHead>Web address</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {pages.map((p, i) => (
                  <TableRow key={p.id}>
                    <TableCell><Link href={`/app/${slug}/websites/${site.id}/pages/${p.id}`} className="font-medium hover:underline">{p.title}</Link></TableCell>
                    <TableCell className="text-muted-foreground">/{p.path}</TableCell>
                    <TableCell>
                      {!p.published_version_id ? <StatusBadge>Not live yet</StatusBadge> : p.hasUnpublishedChanges ? <StatusBadge tone="warning">Changes not live yet</StatusBadge> : <StatusBadge tone="success">Live</StatusBadge>}
                      {p.custom_html && <span className="ml-2 text-caption text-muted-foreground">Custom design</span>}
                      {!p.show_in_nav && <span className="ml-2 text-caption text-muted-foreground">Not in menu</span>}
                    </TableCell>
                    <TableCell>
                      <PageRowActions slug={slug} siteId={site.id} pageId={p.id} title={p.title} first={i === 0} last={i === pages.length - 1} isHome={p.path === ""} editable={structure} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {structure && <AddPageForm slug={slug} siteId={site.id} />}
          </CardContent>
        </Card>

        <Card id="design" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>Design</CardTitle>
            <CardDescription>{structure ? "Colors, fonts and logo for the whole site. Change them next to a live preview." : "Colors, fonts and logo for the whole site. Managed by Nexora on this website."}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-4">
            <span className="flex h-10 w-40 overflow-hidden rounded-md border" aria-hidden>
              {Object.values(theme.colors).map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}
            </span>
            <span className="text-label text-muted-foreground">{FONT_CHOICES[theme.fonts.heading]} and {FONT_CHOICES[theme.fonts.body]}</span>
            {structure && firstPage && <Button asChild variant="outline"><Link href={`/app/${slug}/websites/${site.id}/pages/${firstPage.id}?tab=design`}>Change design</Link></Button>}
          </CardContent>
        </Card>

        <Card id="settings" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>Site settings</CardTitle>
            <CardDescription>Header, footer and defaults for Google.</CardDescription>
          </CardHeader>
          <CardContent><SiteSettingsForm slug={slug} siteId={site.id} name={site.name} settings={parseSettings(site.settings)} editable={editable} /></CardContent>
        </Card>

        {ctx.profile.is_platform_admin && ctx.canWrite && (
          <Card id="editing" className="scroll-mt-20">
            <CardHeader>
              <CardTitle>Customer editing</CardTitle>
              <CardDescription>Only Nexora staff see this. Choose how much the business can change on this website.</CardDescription>
            </CardHeader>
            <CardContent><SiteEditingControl slug={slug} siteId={site.id} editing={site.editing} /></CardContent>
          </Card>
        )}

        {ctx.profile.is_platform_admin && ctx.canWrite && (
          <Card id="custom-design" className="scroll-mt-20">
            <CardHeader>
              <CardTitle>Custom design</CardTitle>
              <CardDescription>
                Only Nexora staff see this. Serve a complete hand-built page instead of a page&apos;s blocks, exactly as designed. The page&apos;s
                booking widget can use this business&apos;s Nexora booking, and visits count in Analytics. Publish to put changes live.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <CustomDesignForm slug={slug} siteId={site.id} pages={pages.map((p) => ({ id: p.id, title: p.title, path: p.path, custom: p.custom_html !== null }))} />
            </CardContent>
          </Card>
        )}

        <Card id="domains" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>Domains</CardTitle>
            <CardDescription>
              Until a domain is connected, your site lives at {`/sites/${site.slug}`} on Nexora.
              {ctx.profile.is_platform_admin
                ? vercelDomainsConfigured()
                  ? " Adding a domain connects it to Vercel and shows the DNS records the owner needs to add. The secure certificate is automatic."
                  : " Automatic setup is off until the Vercel token is set, so domains added here also need adding in Vercel by hand."
                : " Nexora connects your own domain for you."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            {domains.length > 0 && (
              <Table stack>
                <TableHeader><TableRow><TableHead>Domain</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                <TableBody>
                  {domains.map((d) => (
                    <Fragment key={d.id}>
                      <TableRow>
                        <TableCell className="font-medium">{d.hostname}{d.is_primary && <span className="ml-2 text-caption text-muted-foreground">Main address</span>}</TableCell>
                        <TableCell><StatusBadge tone={d.status === "active" ? "success" : d.status === "failed" ? "danger" : "neutral"}>{d.status === "active" ? "Connected" : d.status === "failed" ? "Problem" : "Waiting for DNS"}</StatusBadge></TableCell>
                        <TableCell>{ctx.profile.is_platform_admin && ctx.canWrite && <DomainActions slug={slug} siteId={site.id} domainId={d.id} hostname={d.hostname} isPrimary={d.is_primary} />}</TableCell>
                      </TableRow>
                      {d.status_detail?.message && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell colSpan={3} className="whitespace-normal pt-0">
                            <DomainHelp detail={d.status_detail} active={d.status === "active"} />
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            )}
            {ctx.profile.is_platform_admin && ctx.canWrite && <AddDomainForm slug={slug} siteId={site.id} />}
          </CardContent>
        </Card>

        {(ctx.role === "owner" || ctx.profile.is_platform_admin) && ctx.canWrite && (
          <Card id="delete" className="scroll-mt-20 border-destructive/40">
            <CardHeader>
              <CardTitle>Delete website</CardTitle>
              <CardDescription>Only the business owner can do this.</CardDescription>
            </CardHeader>
            <CardContent><DeleteSiteForm slug={slug} siteId={site.id} name={site.name} domains={domains.map((d) => d.hostname)} /></CardContent>
          </Card>
        )}
      </div>
    </PageContainer>
  );
}

function DomainHelp({ detail, active }: { detail: DomainDetail; active: boolean }) {
  const checked = detail.checked_at ? new Date(detail.checked_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : null;
  return (
    <div className="grid gap-2 text-label">
      <p className={active ? "text-muted-foreground" : ""}>{detail.message}{checked && <span className="text-muted-foreground"> Last checked {checked}.</span>}</p>
      {!active && (detail.records?.length ?? 0) > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-label">
            <caption className="sr-only">DNS records to add at the domain registrar</caption>
            <thead className="bg-muted/50 text-caption text-muted-foreground">
              <tr><th className="px-3 py-2 font-medium">Type</th><th className="px-3 py-2 font-medium">Name</th><th className="px-3 py-2 font-medium">Value</th><th className="px-3 py-2 font-medium">Why</th></tr>
            </thead>
            <tbody>
              {detail.records!.map((r) => (
                <tr key={`${r.type}-${r.name}-${r.value}`} className="border-t">
                  <td className="px-3 py-2 font-mono">{r.type}</td>
                  <td className="px-3 py-2 font-mono">{r.name}</td>
                  <td className="break-all px-3 py-2 font-mono">{r.value}</td>
                  <td className="px-3 py-2 text-muted-foreground">{r.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
