import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { getDefaultPipeline } from "@/server/services/crm";
import { AddStageForm, StageRowForm } from "../../contacts/crm-forms";

export const metadata: Metadata = { title: "Pipeline stages" };

export default async function StagesPage({ params }: PageProps<"/app/[tenant]/leads/stages">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx || !roleAtLeast(ctx.role, "admin")) notFound();
  const pipeline = await getDefaultPipeline(ctx.tenant.id);
  if (!pipeline) notFound();
  const editable = ctx.canWrite;
  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="Pipeline stages"
        description="The columns on your Leads board, in order. Leads in a Won or Lost stage count as closed."
        actions={<Button asChild variant="ghost"><Link href={`/app/${slug}/leads`}><ArrowLeft className="size-4" aria-hidden /> Leads</Link></Button>}
      />
      <Card>
        <CardHeader>
          <CardTitle>{pipeline.pipeline.name}</CardTitle>
          <CardDescription>A stage can only be deleted once no leads are in it.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {editable ? (
            <>
              <ol>
                {pipeline.stages.map((s, i) => (
                  <StageRowForm key={`${s.id}-${s.position}-${s.name}-${s.kind}`} slug={slug} stage={s} first={i === 0} last={i === pipeline.stages.length - 1} />
                ))}
              </ol>
              <AddStageForm slug={slug} pipelineId={pipeline.pipeline.id} />
            </>
          ) : (
            <ol className="grid gap-2">{pipeline.stages.map((s) => <li key={s.id}>{s.name}</li>)}</ol>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
