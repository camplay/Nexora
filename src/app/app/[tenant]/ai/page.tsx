import type { Metadata } from "next";
import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { MODE_HELP, MODE_LABELS } from "@/lib/ai-actions";
import { roleAtLeast } from "@/server/auth/roles";
import { formatCredits } from "@/server/ai/credits";
import { aiConfigured, getAiBalance } from "@/server/services/ai";
import * as aiActions from "@/server/services/ai-actions";
import { AiSwitchForm } from "../settings/forms";
import { latestInsights } from "@/server/services/ai-insights";
import type { Insights } from "@/server/ai/prompts/insights";
import { AiTabs, PlanDayCard } from "./forms";
import { InsightCards } from "./insights/parts";
import { ActionCard, DemoPlaceholder, aiPageContext, canApprove } from "./shared";

export const metadata: Metadata = { title: "AI" };

// "Do it" runs the action in this request.
export const maxDuration = 60;

export default async function AiHomePage({ params }: PageProps<"/app/[tenant]/ai">) {
  const { tenant: slug } = await params;
  const ctx = await aiPageContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const staff = roleAtLeast(ctx.role, "staff");
  const admin = roleAtLeast(ctx.role, "admin");
  const [balance, settings, open, recent, insights] = await Promise.all([
    getAiBalance(ctx.tenant.id),
    aiActions.getAutonomySettings(ctx.tenant.id),
    staff ? aiActions.listOpenActions(ctx.tenant.id) : Promise.resolve([]),
    staff ? aiActions.listRecentActions(ctx.tenant.id, 6) : Promise.resolve([]),
    admin ? latestInsights(ctx.tenant.id) : Promise.resolve(null),
  ]);
  const types = new Map(settings.types.map((t) => [t.key, t]));
  const suggestions = open.filter((a) => a.mode === "advisory");
  const approvals = open.filter((a) => a.mode !== "advisory" && canApprove(ctx.role, types.get(a.action_type)));
  const history = recent.filter((a) => a.status !== "proposed");
  const on = balance?.enabled ?? false;

  return (
    <PageContainer>
      <PageHeader title="AI" description="What AI suggests, what is waiting for you, and what it did." />
      <AiTabs approvals={approvals.length} />

      {!aiConfigured() && (
        <p className="mb-6 rounded-lg border bg-muted/50 px-4 py-3 text-label text-muted-foreground">
          AI isn&apos;t connected on Nexora yet. You can choose what AI may do now; suggestions start once it is connected.
        </p>
      )}

      <div className="mb-8 grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              AI for your business <StatusBadge tone={on ? "active" : "neutral"}>{on ? "On" : "Off"}</StatusBadge>
            </CardTitle>
            <CardDescription>
              {on ? "Turning it off stops every AI request and action straight away." : "Nothing AI-powered runs while it is off."}
            </CardDescription>
          </CardHeader>
          {admin && ctx.canWrite && balance && (
            <CardContent>
              <AiSwitchForm slug={slug} enabled={on} canTurnOn={roleAtLeast(ctx.role, "owner")} />
            </CardContent>
          )}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{balance ? `${formatCredits(balance.availableUnits)} credits` : "Credits"}</CardTitle>
            <CardDescription>Available for AI right now.</CardDescription>
          </CardHeader>
          <CardContent>
            <Link className="text-label text-info-ink underline-offset-4 hover:underline" href={`/app/${slug}/ai/usage`}>See usage</Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Most AI may do: {MODE_LABELS[settings.ceiling]}</CardTitle>
            <CardDescription>{MODE_HELP[settings.ceiling]}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link className="text-label text-info-ink underline-offset-4 hover:underline" href={`/app/${slug}/ai/settings`}>
              {admin ? "Change what AI may do" : "See what AI may do"}
            </Link>
          </CardContent>
        </Card>
      </div>

      {!staff ? (
        <EmptyState icon={Lightbulb} title="Suggestions are for your team" description="Staff, admins and owners see AI suggestions and approvals here." />
      ) : (
        <div className="grid gap-8">
          {approvals.length > 0 && (
            <p className="rounded-lg border border-warning/40 bg-warning-subtle px-4 py-3 text-label">
              {approvals.length === 1 ? "1 action is" : `${approvals.length} actions are`} waiting for your approval.{" "}
              <Link className="font-medium underline underline-offset-4" href={`/app/${slug}/ai/approvals`}>Review</Link>
            </p>
          )}
          {aiConfigured() && on && ctx.canWrite && (
            <Card>
              <CardHeader>
                <CardTitle>Plan my day</CardTitle>
                <CardDescription>AI puts today&apos;s appointments, open tasks and waiting leads in order, and points out anything at risk.</CardDescription>
              </CardHeader>
              <CardContent><PlanDayCard slug={slug} /></CardContent>
            </Card>
          )}
          {insights && (
            <section aria-labelledby="insights" className="grid gap-3">
              <div className="flex items-end justify-between gap-2">
                <h2 id="insights" className="text-heading">Latest insights</h2>
                <Link className="text-label text-info-ink underline-offset-4 hover:underline" href={`/app/${slug}/ai/insights`}>All insights</Link>
              </div>
              <InsightCards insights={insights.body as Insights} />
            </section>
          )}
          <section aria-labelledby="suggestions" className="grid gap-3">
            <h2 id="suggestions" className="text-heading">Suggestions</h2>
            {suggestions.length === 0 ? (
              <EmptyState
                icon={Lightbulb}
                title="No suggestions right now"
                description="When AI spots something worth doing, like a follow-up task or a reply, it shows up here for you to do or dismiss."
              />
            ) : (
              suggestions.map((a) => (
                <ActionCard key={a.id} action={a} type={types.get(a.action_type)} slug={slug} timeZone={ctx.tenant.timezone}
                  role={ctx.role} canWrite={ctx.canWrite} approveLabel={a.action_type === "reply.draft" ? "Keep draft" : "Do it"} />
              ))
            )}
          </section>
          {history.length > 0 && (
            <section aria-labelledby="recent" className="grid gap-3">
              <div className="flex items-end justify-between gap-2">
                <h2 id="recent" className="text-heading">Recently</h2>
                <Link className="text-label text-info-ink underline-offset-4 hover:underline" href={`/app/${slug}/ai/activity`}>All activity</Link>
              </div>
              {history.map((a) => (
                <ActionCard key={a.id} action={a} type={types.get(a.action_type)} slug={slug} timeZone={ctx.tenant.timezone} role={ctx.role} canWrite={ctx.canWrite} />
              ))}
            </section>
          )}
        </div>
      )}
    </PageContainer>
  );
}
