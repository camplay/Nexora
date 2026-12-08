import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { RECIPES, stepSummary, TRIGGER_LABELS } from "@/lib/automations";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import * as automations from "@/server/services/automations";
import { EnableButton, RecipeButton } from "./builder";
import { RunsTable } from "./runs";

export const metadata: Metadata = { title: "Automations" };


export default async function AutomationsPage({ params }: PageProps<"/app/[tenant]/automations">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  if (!ws) notFound();
  // The demo workspace has no database behind it.
  if (!ws.tenant) return <SectionPlaceholder segment="automations" plannedFeatures={["review requests", "lead follow-ups", "tasks", "texts"]} />;
  const ctx = ws.tenant;
  const editable = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const [list, counts, runs] = await Promise.all([
    automations.listAutomations(ctx.tenant.id),
    automations.runCounts(ctx.tenant.id),
    automations.listRuns(ctx.tenant.id, undefined, 20),
  ]);
  const names = Object.fromEntries(list.map((a) => [a.id, a.name]));
  const used = new Set(list.map((a) => a.name));

  return (
    <PageContainer className="max-w-5xl">
      <PageHeader
        title="Automations"
        description="Follow up on leads and jobs automatically: texts, tasks, tags and stage moves, on a schedule."
        actions={editable ? <Button asChild><Link href={`/app/${slug}/automations/new`}>New automation</Link></Button> : undefined}
      />
      <div className="grid gap-6">
        {list.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-body text-muted-foreground">
            No automations yet.{editable ? " Start from a recipe below, or build your own." : " An owner or admin can set them up."}
          </p>
        ) : (
          <ul className="grid gap-3">
            {list.map((a) => (
              <li key={a.id}>
                <Card>
                  <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                    <div className="grid min-w-0 gap-1">
                      <CardTitle className="flex flex-wrap items-center gap-2">
                        <Link href={`/app/${slug}/automations/${a.id}`} className="hover:underline">{a.name}</Link>
                        <StatusBadge tone={a.enabled ? "success" : "neutral"}>{a.enabled ? "On" : "Off"}</StatusBadge>
                      </CardTitle>
                      <CardDescription>
                        When {TRIGGER_LABELS[a.trigger].toLowerCase()}: {a.steps.map(stepSummary).join(", then ")}.
                      </CardDescription>
                      <span className="text-caption text-muted-foreground">
                        {counts[a.id]?.total ?? 0} run{counts[a.id]?.total === 1 ? "" : "s"} in the last 30 days{counts[a.id]?.waiting ? `, ${counts[a.id].waiting} in progress` : ""}
                      </span>
                    </div>
                    {editable && <EnableButton slug={slug} id={a.id} enabled={a.enabled} />}
                  </CardHeader>
                </Card>
              </li>
            ))}
          </ul>
        )}

        {editable && (
          <Card>
            <CardHeader>
              <CardTitle>Recipes</CardTitle>
              <CardDescription>Ready-made automations. Each starts turned off so you can check the wording first.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-4 md:grid-cols-2">
                {RECIPES.map((r) => (
                  <li key={r.key} className="grid content-between gap-3 rounded-lg border p-4">
                    <div className="grid gap-1">
                      <span className="font-medium">{r.name}</span>
                      <span className="text-label text-muted-foreground">{r.description}</span>
                    </div>
                    {used.has(r.input.name) ? <span className="text-label text-muted-foreground">Already added</span> : <RecipeButton slug={slug} recipe={r.key} />}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Recent runs</CardTitle>
            <CardDescription>Every time an automation starts for a customer.</CardDescription>
          </CardHeader>
          <CardContent><RunsTable slug={slug} runs={runs} names={names} timeZone={ctx.tenant.timezone} canStop={roleAtLeast(ctx.role, "staff") && ctx.canWrite} /></CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
