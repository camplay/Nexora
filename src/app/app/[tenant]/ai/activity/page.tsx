import type { Metadata } from "next";
import { History } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/crm";
import { roleAtLeast } from "@/server/auth/roles";
import { formatCredits } from "@/server/ai/credits";
import { FEATURES } from "@/server/ai/features";
import * as aiActions from "@/server/services/ai-actions";
import type { AiRequestRow } from "@/server/services/ai-actions";
import { listMembers } from "@/server/services/crm";
import { AiTabs } from "../forms";
import { DemoPlaceholder, STATUS_LABEL, aiPageContext, triggerText } from "../shared";

export const metadata: Metadata = { title: "AI activity" };

const REQUEST_STATUS: Record<AiRequestRow["status"], { label: string; tone: StatusTone }> = {
  reserved: { label: "Starting", tone: "info" },
  running: { label: "Running", tone: "info" },
  succeeded: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  rejected: { label: "Not run", tone: "neutral" },
  abandoned: { label: "Interrupted", tone: "warning" },
};

const REJECT_REASONS: Record<string, string> = {
  insufficient_credits: "Not enough credits",
  ai_off: "AI was off",
  ai_off_platform: "Paused by Nexora",
  feature_off: "Feature switched off",
  business_inactive: "Account suspended",
  billing_hold: "Billing hold",
  rate_limited: "Too many at once",
  daily_limit: "Daily limit reached",
  busy: "Too many running",
  duplicate: "Duplicate",
};

function featureLabel(key: string) {
  return (FEATURES as Record<string, { label: string }>)[key]?.label ?? key;
}

export default async function AiActivityPage({ params }: PageProps<"/app/[tenant]/ai/activity">) {
  const { tenant: slug } = await params;
  const ctx = await aiPageContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const staff = roleAtLeast(ctx.role, "staff");
  const admin = roleAtLeast(ctx.role, "admin");
  const tz = ctx.tenant.timezone;
  const [settings, actions, requests, members] = await Promise.all([
    aiActions.getAutonomySettings(ctx.tenant.id),
    staff ? aiActions.listRecentActions(ctx.tenant.id, 100) : Promise.resolve([]),
    aiActions.listAiRequests(ctx.tenant.id, { limit: 100 }),
    listMembers(ctx.tenant.id),
  ]);
  const types = new Map(settings.types.map((t) => [t.key, t.label]));
  const names = new Map(members.map((m) => [m.id, m.name]));
  const who = (r: AiRequestRow) =>
    r.actor_type === "system" ? "Automatic" : r.actor_type === "platform" ? "Nexora support" : (r.user_id && names.get(r.user_id)) || "Team member";

  return (
    <PageContainer>
      <PageHeader
        title="AI"
        description={admin ? "Every AI request and action for your business." : "Your own AI requests, and what AI did for the business."}
      />
      <AiTabs />
      <div className="grid gap-10">
        {staff && (
          <section aria-labelledby="actions" className="grid gap-3">
            <h2 id="actions" className="text-heading">Actions</h2>
            {actions.length === 0 ? (
              <EmptyState icon={History} title="No AI actions yet" description="Tasks, notes, texts and other things AI suggests or does will be listed here." />
            ) : (
              <Table stack>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>What</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead>Approved by</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {actions.map((a) => {
                    const s = STATUS_LABEL[a.status];
                    return (
                      <TableRow key={a.id}>
                        <TableCell className="whitespace-nowrap">{formatDateTime(a.created_at, tz)}</TableCell>
                        <TableCell>{types.get(a.action_type) ?? a.action_type}</TableCell>
                        <TableCell>
                          <span className="block">{a.summary}</span>
                          <span className="block text-caption text-muted-foreground">{triggerText(a)}</span>
                        </TableCell>
                        <TableCell>
                          <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                          {a.status === "failed" && a.error && <span className="mt-1 block text-caption text-muted-foreground">{a.error}</span>}
                        </TableCell>
                        <TableCell>
                          {a.mode === "autonomous" && !a.approved_by ? "Automatic" : a.approved_by ? names.get(a.approved_by) ?? "Team member" : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </section>
        )}

        <section aria-labelledby="requests" className="grid gap-3">
          <h2 id="requests" className="text-heading">AI requests</h2>
          {requests.length === 0 ? (
            <EmptyState icon={History} title="No AI requests yet" description="Each time AI writes or checks something, it is listed here with the credits it used." />
          ) : (
            <Table stack>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Feature</TableHead>
                  <TableHead>Who</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead className="text-right">Credits</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.map((r) => {
                  const s = REQUEST_STATUS[r.status];
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(r.created_at, tz)}</TableCell>
                      <TableCell>{featureLabel(r.feature)}</TableCell>
                      <TableCell>{who(r)}</TableCell>
                      <TableCell>
                        <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                        {r.status === "rejected" && r.reject_reason && (
                          <span className="mt-1 block text-caption text-muted-foreground">{REJECT_REASONS[r.reject_reason] ?? r.reject_reason}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.credit_units ? formatCredits(r.credit_units) : "0"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      </div>
    </PageContainer>
  );
}
