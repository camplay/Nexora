import Link from "next/link";
import { AskNexoraPrompts } from "@/components/shell/ask-nexora";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/crm";
import { roleAtLeast } from "@/server/auth/roles";
import type { TenantContext } from "@/server/auth/tenant";
import { formatCredits } from "@/server/ai/credits";
import type { Insights } from "@/server/ai/prompts/insights";
import { zonedToIso } from "@/server/ai/prompts/proposals";
import { aiConfigured, getAiBalance } from "@/server/services/ai";
import * as aiActions from "@/server/services/ai-actions";
import { latestInsights, todaysBriefing } from "@/server/services/ai-insights";
import { localDay } from "@/server/services/signals";
import { PlanDayCard } from "./ai/plan-day";
import { ActionCard, STATUS_LABEL, approveLabelFor, canApprove } from "./ai/shared";

/**
 * The AI half of the Command Center home: what is waiting for this person, plan my day, the
 * latest insight, what AI did lately, and Ask Nexora. Reads run as the person (RLS), and
 * staff-only parts are skipped for viewers.
 */

const QUESTIONS = ["Who should I follow up with today?", "What's on the calendar tomorrow?", "How did this week go?"];

export async function loadCommandCenter(ctx: TenantContext) {
  const staff = roleAtLeast(ctx.role, "staff");
  const admin = roleAtLeast(ctx.role, "admin");
  const midnight = zonedToIso(`${localDay(ctx.tenant.timezone)}T00:00`, ctx.tenant.timezone);
  const [balance, settings, open, recent, insights, briefing] = await Promise.all([
    getAiBalance(ctx.tenant.id),
    staff ? aiActions.getAutonomySettings(ctx.tenant.id) : Promise.resolve(null),
    staff ? aiActions.listOpenActions(ctx.tenant.id, { limit: 50 }) : Promise.resolve([]),
    staff ? aiActions.listRecentActions(ctx.tenant.id, 8) : Promise.resolve([]),
    admin ? latestInsights(ctx.tenant.id) : Promise.resolve(null),
    admin && midnight ? todaysBriefing(ctx.tenant.id, midnight) : Promise.resolve(null),
  ]);
  return { balance, settings, open, recent, insights, briefing };
}

export function CommandCenterCard({ ctx, data }: { ctx: TenantContext; data: Awaited<ReturnType<typeof loadCommandCenter>> }) {
  const { balance, settings, open, recent, insights, briefing } = data;
  const staff = roleAtLeast(ctx.role, "staff");
  const slug = ctx.tenant.slug;
  const base = `/app/${slug}`;
  const types = new Map((settings?.types ?? []).map((t) => [t.key, t]));
  const approvals = open.filter((a) => a.mode !== "advisory" && canApprove(ctx.role, types.get(a.action_type)));
  const suggestions = open.filter((a) => a.mode === "advisory");
  const waiting = [...approvals, ...suggestions];
  const done = recent.filter((a) => a.status !== "proposed").slice(0, 3);
  const connected = aiConfigured();
  const on = connected && (balance?.enabled ?? false);
  const tz = ctx.tenant.timezone;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          AI <StatusBadge tone={on ? "active" : "neutral"}>{on ? "On" : "Off"}</StatusBadge>
          {balance && on && <span className="text-caption font-normal text-muted-foreground">{formatCredits(balance.availableUnits)} credits left</span>}
        </CardTitle>
        <CardDescription>
          {!connected
            ? "AI isn't connected on Nexora yet. Suggestions and answers start once it is."
            : !on
              ? "AI is switched off for your business. An owner can turn it on in AI settings."
              : "Ask anything, and review what AI has lined up for you."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 [&>*]:min-w-0">
        {briefing && (
          <section aria-labelledby="cc-briefing" className="grid gap-2">
            <h3 id="cc-briefing" className="text-label font-semibold">This morning</h3>
            <p className="text-body">{briefing.body.headline}</p>
            {briefing.body.points.length > 0 && (
              <ul className="grid list-disc gap-1 pl-5 text-label">
                {briefing.body.points.map((p, i) => (
                  <li key={i}>
                    {p.path ? <Link className="underline-offset-4 hover:underline" href={`${base}${p.path}`}>{p.text}</Link> : p.text}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {on && <AskNexoraPrompts questions={QUESTIONS} />}

        {staff && (
          <section aria-labelledby="cc-waiting" className="grid gap-3">
            <div className="flex items-end justify-between gap-2">
              <h3 id="cc-waiting" className="text-label font-semibold">
                Waiting on you{waiting.length > 0 && <span className="ml-1.5 text-muted-foreground tabular-nums">{waiting.length}</span>}
              </h3>
              {waiting.length > 3 && (
                <Link className="text-label text-info-ink underline-offset-4 hover:underline" href={`${base}/ai${approvals.length ? "/approvals" : ""}`}>See all</Link>
              )}
            </div>
            {waiting.length === 0 ? (
              <p className="text-label text-muted-foreground">Nothing waiting. When AI suggests a follow-up or needs your OK, it shows up here.</p>
            ) : (
              waiting.slice(0, 3).map((a) => (
                <ActionCard key={a.id} action={a} type={types.get(a.action_type)} slug={slug} timeZone={tz}
                  role={ctx.role} canWrite={ctx.canWrite} approveLabel={approveLabelFor(a)} />
              ))
            )}
          </section>
        )}

        {staff && on && ctx.canWrite && (
          <section aria-labelledby="cc-plan" className="grid gap-2">
            <h3 id="cc-plan" className="text-label font-semibold">Plan my day</h3>
            <PlanDayCard slug={slug} />
          </section>
        )}

        {insights && (
          <section aria-labelledby="cc-insight" className="grid gap-1">
            <h3 id="cc-insight" className="text-label font-semibold">Latest insight</h3>
            <p className="text-body">{(insights.body as Insights).headline}</p>
            <Link className="text-label text-info-ink underline-offset-4 hover:underline" href={`${base}/ai/insights`}>Read the insights</Link>
          </section>
        )}

        {done.length > 0 && (
          <section aria-labelledby="cc-recent" className="grid gap-2">
            <div className="flex items-end justify-between gap-2">
              <h3 id="cc-recent" className="text-label font-semibold">AI lately</h3>
              <Link className="text-label text-info-ink underline-offset-4 hover:underline" href={`${base}/ai/activity`}>All AI activity</Link>
            </div>
            <ul className="grid gap-1.5">
              {done.map((a) => {
                const s = STATUS_LABEL[a.status];
                return (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-label">
                    <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                    <span className="min-w-0 flex-1 truncate">{a.summary}</span>
                    <span className="text-caption text-muted-foreground">{formatDateTime(a.finished_at ?? a.created_at, tz)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </CardContent>
    </Card>
  );
}
