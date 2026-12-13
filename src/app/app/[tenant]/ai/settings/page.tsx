import type { Metadata } from "next";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { MODE_LABELS, modeRank, modesUpTo, type AiMode } from "@/lib/ai-actions";
import { ROLE_LABELS, roleAtLeast } from "@/server/auth/roles";
import { getAiBalance } from "@/server/services/ai";
import * as aiActions from "@/server/services/ai-actions";
import { getFeatureSwitches } from "@/server/services/ai-assistant";
import { AiSwitchForm } from "../../settings/forms";
import { ActionModeForm, AiTabs, CeilingForm, FeatureSwitchForm } from "../forms";
import { DemoPlaceholder, aiPageContext } from "../shared";

export const metadata: Metadata = { title: "AI settings" };

const RISK = { low: "Low risk", medium: "Medium risk", high: "High risk" } as const;

export default async function AiSettingsPage({ params }: PageProps<"/app/[tenant]/ai/settings">) {
  const { tenant: slug } = await params;
  const ctx = await aiPageContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const owner = roleAtLeast(ctx.role, "owner");
  const admin = roleAtLeast(ctx.role, "admin");
  const canEdit = admin && ctx.canWrite;
  const [balance, settings, switches] = await Promise.all([
    getAiBalance(ctx.tenant.id),
    aiActions.getAutonomySettings(ctx.tenant.id),
    getFeatureSwitches(ctx.tenant.id),
  ]);
  const on = balance?.enabled ?? false;

  return (
    <PageContainer>
      <PageHeader title="AI" description={canEdit ? "Choose what AI may do for your business." : "What AI may do for this business. Owners and admins can change it."} />
      <AiTabs />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Turn AI off <StatusBadge tone={on ? "active" : "neutral"}>{on ? "AI is on" : "AI is off"}</StatusBadge>
            </CardTitle>
            <CardDescription>
              Stops every AI request and action straight away, including anything already approved. Owners and admins can turn it off; only an owner can turn it back on.
            </CardDescription>
          </CardHeader>
          {canEdit && balance && (
            <CardContent>
              <AiSwitchForm slug={slug} enabled={on} canTurnOn={owner} />
            </CardContent>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Most AI may do</CardTitle>
            <CardDescription>
              A limit over every action below. Only an owner can raise it; admins can lower it.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CeilingForm slug={slug} ceiling={settings.ceiling} canRaise={owner && ctx.canWrite} canEdit={canEdit} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Automatic AI</CardTitle>
            <CardDescription>
              AI that runs by itself when something happens. Each run uses credits (about 3 for a new lead, under 1 for a text). If credits run out it simply skips. What it prepares follows your settings below.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid divide-y">
            {[
              { key: "lead_response", label: "Answer new website leads", text: "When someone sends your website form, AI summarizes it, rates the lead, plans a follow-up task and drafts a first reply." },
              { key: "reply_draft", label: "Reply to incoming texts", text: "When a customer texts you, AI writes a reply. Whether it is sent, waits for approval or is only suggested depends on the “Send a text” setting." },
              { key: "insights", label: "Weekly insights", text: "Every Monday, AI reads last week’s numbers (counts only, no customer details) and writes a few insight cards on the Insights page. About 5 credits a week." },
              { key: "briefing", label: "Morning briefing", text: "Early each morning, AI reads today’s appointments and anything slipping, and writes a short briefing at the top of your Command Center. Owners and admins see it. About 1 credit a day." },
            ].map((f) => {
              const on = switches[f.key as keyof typeof switches];
              return (
                <div key={f.key} className="grid gap-2 py-4 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div>
                    <p className="flex items-center gap-2 text-body font-semibold">{f.label} <StatusBadge tone={on ? "active" : "neutral"}>{on ? "On" : "Off"}</StatusBadge></p>
                    <p className="mt-0.5 text-label text-muted-foreground">{f.text}</p>
                  </div>
                  <FeatureSwitchForm slug={slug} feature={f.key} enabled={on} disabled={!canEdit} />
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Each action</CardTitle>
            <CardDescription>
              Automatic actions show in Activity. If the person who allowed an automatic action stops being an owner or admin, it goes back to asking first.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid divide-y">
            {settings.types.map((t) => {
              const limited = modeRank(t.effective_mode) < modeRank(t.mode);
              const choices = t.available ? modesUpTo(t.max_mode) : modesUpTo("advisory" as AiMode);
              return (
                <div key={t.key} className="grid gap-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-body font-semibold">
                      {t.label}
                      <StatusBadge tone={t.risk === "high" ? "warning" : "neutral"}>{RISK[t.risk]}</StatusBadge>
                      {!t.available && <StatusBadge tone="neutral">Coming later</StatusBadge>}
                    </p>
                    <p className="mt-0.5 text-label text-muted-foreground">{t.sentence}</p>
                    <p className="mt-1 text-caption text-muted-foreground">
                      Now: {MODE_LABELS[t.effective_mode]}
                      {limited ? " (limited by the setting above)" : ""}
                      {t.effective_mode === "approval" || t.effective_mode === "advisory"
                        ? t.approver_role ? ` · ${ROLE_LABELS[t.approver_role]} or above can approve` : ""
                        : ""}
                      {t.mode === "autonomous" && t.granted_by_name ? ` · allowed by ${t.granted_by_name}` : ""}
                      {t.effective_mode === "autonomous" ? ` · ${t.used_today} of ${t.daily_limit} today` : ""}
                    </p>
                  </div>
                  <ActionModeForm
                    slug={slug}
                    type={t.key}
                    mode={t.available ? t.mode : (modeRank(t.mode) > modeRank("advisory") ? "advisory" : t.mode)}
                    modes={choices}
                    limit={t.daily_limit}
                    showLimit={t.available && t.max_mode === "autonomous"}
                    disabled={!canEdit}
                  />
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
