import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadPublicPage, loadPublicSite, pathFromSegments } from "@/site-engine/data";
import { AttributionCapture } from "@/site-engine/attribution-capture";
import { SitePageView } from "@/site-engine/render";
import { ViewBeacon } from "@/site-engine/view-beacon";
import { buildMetadata } from "@/site-engine/seo";

/**
 * Public client website pages. Reached at /sites/<slug>/... on the platform host, or at any
 * path on a client's own domain (the proxy rewrites those requests here).
 */

async function load(params: PageProps<"/sites/[key]/[[...path]]">["params"]) {
  const { key, path } = await params;
  const site = await loadPublicSite(key);
  if (!site) return null;
  const page = await loadPublicPage(site, pathFromSegments(path));
  return page ? { site, page } : null;
}

export async function generateMetadata({ params }: PageProps<"/sites/[key]/[[...path]]">): Promise<Metadata> {
  const found = await load(params);
  if (!found) return { title: "Page not found", robots: { index: false } };
  return buildMetadata(found.site, found.page);
}

async function SitePage({ params }: { params: PageProps<"/sites/[key]/[[...path]]">["params"] }) {
  const found = await load(params);
  if (!found) notFound();
  return (
    <>
      <AttributionCapture basePath={found.site.basePath} />
      <SitePageView site={found.site} page={found.page} />
      <ViewBeacon siteId={found.site.id} path={found.page.path} />
    </>
  );
}

export default function Page({ params }: PageProps<"/sites/[key]/[[...path]]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh" />}>
      <SitePage params={params} />
    </Suspense>
  );
}
