import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireProfile } from "@/server/auth/session";
import { loadDraftSite } from "@/server/preview/load";
import { contentToPage, pathFromSegments } from "@/site-engine/data";
import { SitePageView } from "@/site-engine/render";

/**
 * Draft preview for signed-in members. Reads run as the user, so RLS only allows sites of
 * businesses they belong to. Never indexed, never cached.
 */
export const metadata: Metadata = { title: "Draft preview", robots: { index: false, follow: false } };

async function Preview({ params }: { params: PageProps<"/preview/[siteId]/[[...path]]">["params"] }) {
  const { siteId, path: segments } = await params;
  await requireProfile(`/preview/${siteId}`);
  const loaded = await loadDraftSite(siteId, `/preview/${siteId}`);
  if (!loaded) notFound();
  const { pages, render } = loaded;
  const path = pathFromSegments(segments);
  const page = pages.find((p) => p.path === path);
  if (!page) notFound();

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
