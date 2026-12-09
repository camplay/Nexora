import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay } from "@/lib/crm";
import { roleAtLeast } from "@/server/auth/roles";
import type { Insights, Report } from "@/server/ai/prompts/insights";
import { getReport } from "@/server/services/ai-insights";
import { DeleteReportButton, PrintButton } from "../../forms";
import { DemoPlaceholder, aiPageContext } from "../../shared";
import { InsightCards, MetricTiles } from "../parts";

export const metadata: Metadata = { title: "Report" };

export default async function AiReportPage({ params }: PageProps<"/app/[tenant]/ai/insights/[reportId]">) {
  const { tenant: slug, reportId } = await params;
  const ctx = await aiPageContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  if (!roleAtLeast(ctx.role, "admin") || !/^[0-9a-f-]{36}$/i.test(reportId)) notFound();
  const report = await getReport(ctx.tenant.id, reportId);
  if (!report) notFound();
  const tz = ctx.tenant.timezone;
  // The period end is exclusive; show the last day it covers.
  const lastDay = new Date(new Date(report.period_to).getTime() - 1).toISOString();
  const period = `${formatDay(report.period_from, tz)} to ${formatDay(lastDay, tz)}`;

  return (
    <PageContainer>
      <Link href={`/app/${slug}/ai/insights`} className="mb-4 inline-flex items-center gap-1 text-label text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeft className="size-4" aria-hidden /> Insights
      </Link>
      <PageHeader
        title={report.title}
        description={`${ctx.tenant.name} · ${period} · written by AI ${report.trigger === "weekly" ? "for the weekly insights" : "on request"} on ${formatDay(report.created_at, tz)}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <PrintButton />
            {ctx.canWrite && <DeleteReportButton slug={slug} id={report.id} />}
          </div>
        }
      />
      <div className="grid gap-6">
        {report.kind === "insights" ? (
          <InsightCards insights={report.body as Insights} />
        ) : (
          <ReportBody report={report.body as Report} />
        )}
        <Card className="break-inside-avoid">
          <CardHeader><CardTitle>The numbers it used</CardTitle></CardHeader>
          <CardContent><MetricTiles current={report.metrics.current} previous={report.metrics.previous} /></CardContent>
        </Card>
        <p className="text-caption text-muted-foreground">AI can misread numbers. Check anything important before acting on it.</p>
      </div>
    </PageContainer>
  );
}

function ReportBody({ report }: { report: Report }) {
  return (
    <article className="grid max-w-3xl gap-5 text-body">
      <p className="text-body font-semibold">{report.summary}</p>
      {report.sections.map((s, i) => (
        <section key={i} className="grid gap-1.5">
          <h2 className="text-heading">{s.heading}</h2>
          {s.body.split(/\n{2,}/).map((para, j) => <p key={j} className="whitespace-pre-line">{para}</p>)}
        </section>
      ))}
      {report.nextSteps.length > 0 && (
        <section className="grid gap-1.5">
          <h2 className="text-heading">Next steps</h2>
          <ol className="list-decimal grid gap-1 pl-5">{report.nextSteps.map((n, i) => <li key={i}>{n}</li>)}</ol>
        </section>
      )}
    </article>
  );
}
