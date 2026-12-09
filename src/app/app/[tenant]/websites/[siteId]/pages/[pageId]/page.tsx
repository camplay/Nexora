import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getTenantContext } from "@/server/auth/tenant";
import { canPublish, editAccess } from "@/lib/site-editing";
import { getBusinessForSite, getPage, getSite, listDomains, listPages, listVersions } from "@/server/services/sites";
import { aiConfigured } from "@/server/services/ai";
import { contentToPage } from "@/site-engine/content";
import { seoChecks, seoScore } from "@/site-engine/seo-checks";
import { pageDescription, pageTitle } from "@/site-engine/seo";
import { parseSettings } from "@/site-engine/settings";
import { SeoChecklist } from "../../../seo-checklist";
import { parsePageSeo } from "@/site-engine/settings";
import { PageDetailsForm, RestoreVersionButton } from "../../../forms";
import { SectionEditor } from "../../../section-editor";
import { liveUrl, previewUrl, SITE_STATUS } from "../../../urls";
import { EditorTabs, PageSwitcher } from "../../../editor-chrome";
import { DesignPanel } from "../../../design-panel";
import { parseTheme } from "@/site-engine/theme";
import { LiveEditorProvider, LivePreviewPane, PublishButton, SaveIndicator } from "../../../live-preview";

export const metadata: Metadata = { title: "Edit page" };

// AI rewrites and photo descriptions are Server Actions on this page; give them time to finish.
export const maxDuration = 60;

const UUID = /^[0-9a-f-]{36}$/;

export default async function EditPage({ params, searchParams }: PageProps<"/app/[tenant]/websites/[siteId]/pages/[pageId]">) {
  const { tenant: slug, siteId, pageId } = await params;
  const { tab } = await searchParams;
  const ctx = await getTenantContext(slug);
  const site = UUID.test(siteId) ? await getSite(ctx.tenant.id, siteId) : null;
  const page = site && UUID.test(pageId) ? await getPage(site.id, pageId) : null;
  if (!site || !page) notFound();
  const [versions, domains, business] = await Promise.all([listVersions(page.id), listDomains(site.id), getBusinessForSite(ctx.tenant.id)]);
  // SEO checks run on the saved draft, exactly as the live site would render it.
  const settings = parseSettings(site.settings);
  const draft = contentToPage(page.path, { title: page.title, seo: page.seo, noindex: page.noindex, sections: page.sections });
  const seoSite = { name: site.name, settings, business };
  const checks = seoChecks({
    title: pageTitle(seoSite, draft),
    description: pageDescription(seoSite, draft),
    path: page.path,
    noindex: page.noindex,
    sections: draft.sections,
    focusKeyword: draft.seo.focusKeyword,
    hasShareImage: Boolean(draft.seo.ogImage || settings.seo.ogImage),
  });
  const base = liveUrl(site, domains);
  const seoContext = {
    siteName: site.name,
    titleSuffix: settings.seo.titleSuffix,
    pageUrl: page.path ? `${base}/${page.path}` : base,
    // What Google gets when the page has no description of its own.
    fallbackDescription: pageDescription(seoSite, { ...draft, seo: { ...draft.seo, description: "" } }),
  };
  const access = editAccess({ role: ctx.role, isPlatformAdmin: ctx.profile.is_platform_admin, canWrite: ctx.canWrite, siteEditing: site.editing });
  // Staff and content-only owners edit words and photos; owners and admins also publish and restore.
  const editable = access !== "none";
  const structure = access === "full";
  const publisher = canPublish({ role: ctx.role, isPlatformAdmin: ctx.profile.is_platform_admin, canWrite: ctx.canWrite });
  const fmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: ctx.tenant.timezone });

  const pages = await listPages(site.id);
  const status = SITE_STATUS[site.status];

  return (
    <LiveEditorProvider>
      <div className="[--editor-top:7rem]">
        <div className="sticky top-14 z-20 flex h-14 items-center gap-2 border-b bg-background px-3 sm:gap-3 md:px-4">
          <Button asChild variant="ghost" size="sm" className="shrink-0 px-2">
            <Link href={`/app/${slug}/websites/${site.id}`}><ArrowLeft className="size-4" aria-hidden /><span className="max-sm:sr-only">{site.name}</span></Link>
          </Button>
          <PageSwitcher base={`/app/${slug}/websites/${site.id}/pages`} current={page.id} pages={pages.map((p) => ({ id: p.id, title: p.title, path: p.path }))} />
          <span className="hidden md:inline"><StatusBadge tone={status.tone}>{status.label}</StatusBadge></span>
          <div className="hidden min-w-0 md:block">{editable && <SaveIndicator />}</div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="max-sm:hidden">
              <a href={previewUrl(site.id, page.path)} target="_blank" rel="noreferrer"><ExternalLink className="size-4" aria-hidden /> Open preview</a>
            </Button>
            {publisher && <PublishButton slug={slug} siteId={site.id} live={site.status === "live"} pending={site.status !== "live" || pages.some((p) => p.hasUnpublishedChanges)} />}
          </div>
        </div>
        <div className="grid lg:grid-cols-[minmax(24rem,30rem)_minmax(0,1fr)]">
          <div className="min-w-0 px-4 py-4 md:px-5 lg:pb-[50vh]">
            {editable && <div className="mb-3 md:hidden"><SaveIndicator /></div>}
            <EditorTabs
              initial={typeof tab === "string" ? tab : undefined}
              design={structure ? <DesignPanel slug={slug} siteId={site.id} theme={parseTheme(site.theme)} editable={structure} /> : undefined}
              sections={
                <div className="grid gap-3">
                  <p className="text-label text-muted-foreground">
                    {editable && !structure
                      ? "Change the words, photos and links in each section. Changes save automatically."
                      : "Click a section here or on the preview to edit it. Changes save automatically as a draft."}
                    {publisher ? " Visitors see them after you publish." : " An owner or admin publishes them."}
                  </p>
                  <SectionEditor slug={slug} siteId={site.id} pageId={page.id} initial={page.sections} editable={editable} structure={structure} ai={publisher && aiConfigured()} />
                </div>
              }
              page={
                <>
                  <Card>
                    <CardHeader><CardTitle>Page details</CardTitle></CardHeader>
                    <CardContent>
                      <PageDetailsForm
                        slug={slug} siteId={site.id} pageId={page.id} editable={editable} structure={structure}
                        page={{ title: page.title, path: page.path, seo: parsePageSeo(page.seo), noindex: page.noindex, show_in_nav: page.show_in_nav }}
                        seoContext={seoContext}
                        ai={publisher && aiConfigured()}
                      />
                    </CardContent>
                  </Card>
                  <SeoChecklist checks={checks} score={seoScore(checks)} />
                </>
              }
              history={
                <Card>
                  <CardHeader>
                    <CardTitle>Published versions</CardTitle>
                    <CardDescription>Each publish keeps a copy of this page. Restore one to bring it back into the draft.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {versions.length === 0 ? (
                      <p className="text-label text-muted-foreground">Not published yet.</p>
                    ) : (
                      <ul className="grid gap-3">
                        {versions.map((v, i) => (
                          <li key={v.id} className="grid gap-1 border-b pb-3 last:border-0">
                            <span className="text-label font-medium">{fmt.format(new Date(v.created_at))}{i === 0 && page.published_version_id === v.id && " · live"}</span>
                            <span className="text-caption text-muted-foreground">{v.profiles?.full_name || v.profiles?.email || "Nexora"}</span>
                            {publisher && <RestoreVersionButton slug={slug} siteId={site.id} versionId={v.id} />}
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              }
            />
          </div>
          <LivePreviewPane src={`/editor-frame/${site.id}/${page.id}`} />
        </div>
      </div>
    </LiveEditorProvider>
  );
}
