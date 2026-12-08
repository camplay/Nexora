import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { getTenantContext } from "@/server/auth/tenant";
import { roleAtLeast } from "@/server/auth/roles";
import * as automations from "@/server/services/automations";
import { AutomationBuilder, DeleteAutomationButton, EnableButton } from "../builder";
import { RunsTable } from "../runs";

export const metadata: Metadata = { title: "Automation" };

export default async function AutomationPage({ params, searchParams }: PageProps<"/app/[tenant]/automations/[automationId]">) {
  const { tenant: slug, automationId } = await params;
  const { created } = await searchParams;
  const ctx = await getTenantContext(slug);
  const a = /^[0-9a-f-]{36}$/.test(automationId) ? await automations.getAutomation(ctx.tenant.id, automationId) : null;
  if (!a) notFound();
  const editable = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const [options, runs] = await Promise.all([automations.builderOptions(ctx.tenant.id), automations.listRuns(ctx.tenant.id, a.id, 30)]);

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title={a.name}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge tone={a.enabled ? "success" : "neutral"}>{a.enabled ? "On" : "Off"}</StatusBadge>{a.enabled ? "Running for new events." : "Nothing runs until you turn it on."}</span>}
        actions={
          <>
            <Button asChild variant="outline"><Link href={`/app/${slug}/automations`}>All automations</Link></Button>
            {editable && <EnableButton slug={slug} id={a.id} enabled={a.enabled} />}
          </>
        }
      />
      <div className="grid gap-6">
        {created === "1" && !a.enabled && (
          <p role="status" className="rounded-lg border bg-card p-4 text-body">Created. Check the steps, then press <strong>Turn on</strong>.</p>
        )}
        <AutomationBuilder key={a.updated_at} slug={slug} id={a.id} editable={editable} options={options} initial={{ name: a.name, trigger: a.trigger, filter: a.filter ?? {}, steps: a.steps }} />
        <Card>
          <CardHeader>
            <CardTitle>Runs</CardTitle>
            <CardDescription>Turning the automation off, or a change like a cancelled booking, stops runs that are waiting.</CardDescription>
          </CardHeader>
          <CardContent><RunsTable slug={slug} runs={runs} timeZone={ctx.tenant.timezone} canStop={roleAtLeast(ctx.role, "staff") && ctx.canWrite} /></CardContent>
        </Card>
        {editable && <div><DeleteAutomationButton slug={slug} id={a.id} name={a.name} /></div>}
      </div>
    </PageContainer>
  );
}
