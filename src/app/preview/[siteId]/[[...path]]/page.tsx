import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireProfile } from "@/server/auth/session";
import { getBusinessForSite, getSiteForPreview, listDomains, listPages } from "@/server/services/sites";
import { contentToPage, pathFromSegments } from "@/site-engine/data";
import { SitePageView } from "@/site-engine/render";
import { parseSettings } from "@/site-engine/settings";
import { parseTheme } from "@/site-engine/theme";
import type { RenderSite } from "@/site-engine/types";

/**
 * Draft preview for signed-in members. Reads run as the user, so RLS only allows sites of
 * businesses they belong to. Never indexed, never cached.
 */
export const metadata: Metadata = { title: "Draft preview", robots: { index: false, follow: false } };

async function Preview({ params }: { params: PageProps<"/preview/[siteId]/[[...path]]">["params"] }) {
  const { siteId, path: segments } = await params;
  await requireProfile(`/preview/${siteId}`);
  if (!/^[0-9a-f-]{36}$/.test(siteId)) notFound();
  const site = await getSiteForPreview(siteId);
  if (!site) notFound();
  const path = pathFromSegments(segments);
  const [pages, domains, business] = await Promise.all([listPages(site.id), listDomains(site.id), getBusinessForSite(site.tenant_id)]);
  const page = pages.find((p) => p.path === path);
  if (!page) notFound();

  const render: RenderSite = {
    id: site.id,
    slug: site.slug,
    name: site.name,
    theme: parseTheme(site.theme),
    settings: parseSettings(site.settings),
    business,
    pages: pages.map((p) => ({ path: p.path, title: p.title, show_in_nav: p.show_in_nav, noindex: p.noindex, updated_at: p.updated_at })),
    primaryDomain: domains.find((d) => d.is_primary)?.hostname ?? null,
    basePath: `/preview/${site.id}`,
    origin: "",
    preview: true,
    copyrightYear: null,
  };
  return (
    <>
      <div role="status" className="sticky top-0 z-50 bg-amber-400 px-4 py-2 text-center text-sm font-semibold text-black">
        Draft preview. Only your team can see this. Publish from the dashboard to make it live.
      </div>
      <SitePageView site={render} page={contentToPage(page.path, { title: page.title, seo: page.seo, noindex: page.noindex, sections: page.sections })} />
    </>
  );
}

export default function Page({ params }: PageProps<"/preview/[siteId]/[[...path]]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh" />}>
      <Preview params={params} />
    </Suspense>
  );
}
