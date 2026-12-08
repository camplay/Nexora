import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { aiConfigured, getAiBalance } from "@/server/services/ai";
import { formatCredits } from "@/server/ai/credits";
import { listPages, listSites } from "@/server/services/sites";
import { contentToPage } from "@/site-engine/content";
import { seoChecks, seoScore } from "@/site-engine/seo-checks";
import { pageDescription, pageTitle } from "@/site-engine/seo";
import { parseSettings } from "@/site-engine/settings";
import { fixPageSeoAction } from "../websites/ai-actions";
import { ActionButton } from "../websites/forms";

export const metadata: Metadata = { title: "SEO Manager" };

// "Fill in with AI" is a Server Action on this page.
export const maxDuration = 60;

function tone(score: number) {
  return score >= 80 ? "text-success" : score >= 50 ? "text-warning" : "text-destructive";
}

export default async function SeoPage({ params }: PageProps<"/app/[tenant]/seo">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) {
    return <SectionPlaceholder segment="seo" plannedFeatures={["page titles", "meta descriptions", "schema markup", "sitemaps", "indexing controls"]} />;
  }
  const editable = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const ai = editable && aiConfigured();
  const sites = await listSites(ctx.tenant.id);
  const balance = ai ? await getAiBalance(ctx.tenant.id) : null;

  const rows = await Promise.all(
    sites.map(async (site) => {
      const settings = parseSettings(site.settings);
      const seoSite = { name: site.name, settings };
      const pages = (await listPages(site.id)).map((page) => {
        const draft = contentToPage(page.path, { title: page.title, seo: page.seo, noindex: page.noindex, sections: page.sections });
        const checks = seoChecks({
          title: pageTitle(seoSite, draft),
          description: pageDescription(seoSite, draft),
          path: page.path,
          noindex: page.noindex,
          sections: draft.sections,
          focusKeyword: draft.seo.focusKeyword,
          hasShareImage: Boolean(draft.seo.ogImage || settings.seo.ogImage),
        });
        const todo = checks.filter((c) => c.status !== "good");
        const missingSeo = !draft.seo.title || !draft.seo.description || !draft.seo.focusKeyword;
        return { page, score: seoScore(checks), next: todo.find((c) => c.status === "bad") ?? todo[0], missingSeo };
      });
      const average = pages.length ? Math.round(pages.reduce((n, p) => n + p.score, 0) / pages.length) : 0;
      return { site, pages, average };
    }),
  );

  return (
    <PageContainer>
      <PageHeader
        title="SEO Manager"
        description="How ready each page is for Google, and what to fix next. Scores use your saved drafts."
      />
      <div className="grid gap-6">
        {sites.length === 0 && (
          <EmptyState
            icon={Search}
            title="No website yet"
            description="Create your website first, then check how each page will look to Google here."
            action={editable ? <Button asChild><Link href={`/app/${slug}/websites`}>Go to Websites</Link></Button> : undefined}
          />
        )}
        {ai && balance && (
          <p className="text-label text-muted-foreground">
            “Fill in with AI” writes a Google title, description and focus keyword for any of those that are empty, and saves them to the draft.
            {` Each page uses about 3 credits. ${formatCredits(balance.availableUnits)} credits available.`}
          </p>
        )}
        {rows.map(({ site, pages, average }) => (
          <Card key={site.id}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
              <div className="grid gap-1">
                <CardTitle>{site.name}</CardTitle>
                <CardDescription>{pages.length} {pages.length === 1 ? "page" : "pages"} · average score</CardDescription>
              </div>
              <span className={`text-display tabular-nums ${tone(average)}`} aria-label={`Average SEO score ${average} out of 100`}>{average}</span>
            </CardHeader>
            <CardContent>
              <ul className="grid divide-y">
                {pages.map(({ page, score, next, missingSeo }) => (
                  <li key={page.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                    <span className={`w-10 text-heading tabular-nums ${tone(score)}`} aria-label={`SEO score ${score}`}>{score}</span>
                    <div className="grid min-w-0 flex-1 gap-0.5">
                      <Link href={`/app/${slug}/websites/${site.id}/pages/${page.id}`} className="truncate font-medium hover:underline">
                        {page.title} <span className="font-normal text-muted-foreground">/{page.path}</span>
                      </Link>
                      <span className="text-caption text-muted-foreground">{next ? next.message : "Looks good."}</span>
                    </div>
                    {ai && missingSeo && (
                      <ActionButton action={fixPageSeoAction} values={{ slug, siteId: site.id, pageId: page.id }} label="Fill in with AI" pendingText="Writing…" />
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </PageContainer>
  );
}
