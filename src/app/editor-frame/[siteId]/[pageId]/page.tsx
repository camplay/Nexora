import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireProfile } from "@/server/auth/session";
import { loadDraftSite } from "@/server/preview/load";
import { LiveFrame } from "@/site-engine/live-frame";

/**
 * The live preview inside the website editor. Shown only in a frame on the app's own pages
 * (see next.config.ts), only to signed-in members of the business (RLS). Never indexed.
 */
export const metadata: Metadata = { title: "Live preview", robots: { index: false, follow: false } };

async function Frame({ params }: { params: PageProps<"/editor-frame/[siteId]/[pageId]">["params"] }) {
  const { siteId, pageId } = await params;
  await requireProfile(`/preview/${siteId}`);
  const loaded = await loadDraftSite(siteId, `/preview/${siteId}`);
  const page = loaded?.pages.find((p) => p.id === pageId);
  if (!loaded || !page) notFound();
  return (
    <LiveFrame
      site={loaded.render}
      page={{ path: page.path, title: page.title, seo: page.seo, noindex: page.noindex }}
      sections={Array.isArray(page.sections) ? page.sections : []}
    />
  );
}

export default function Page({ params }: PageProps<"/editor-frame/[siteId]/[pageId]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh" />}>
      <Frame params={params} />
    </Suspense>
  );
}
