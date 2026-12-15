import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROLE_LABELS, type MemberRole } from "@/server/auth/roles";
import { getBusinessProfile, getTenantById, listAuditLog, listMembers, listPendingInvitations } from "@/server/services/tenants";
import { AuditTable } from "../../audit-table";
import { TenantStatusBadge, formatDateTime } from "../../status";
import { DeleteTenantForm, EditTenantForm, ImpersonateForm, InviteForm, StatusForm } from "./forms";
import { AiAdjustForm, AiPeriodForm, AiSwitchForm } from "./ai-forms";
import { formatCredits } from "@/server/ai/credits";
import { getTenantAiAdmin } from "@/server/services/ai-admin";

export const metadata = { title: "Business" };

export default async function TenantDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ impersonate?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const tenant = await getTenantById(id);
  if (!tenant) notFound();
  const [profile, members, invites, audit, ai] = await Promise.all([
    getBusinessProfile(id),
    listMembers(id),
    listPendingInvitations(id),
    listAuditLog({ tenantId: id, limit: 25 }),
    getTenantAiAdmin(id),
  ]);
  const w = ai.wallet;
  const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(micro < 10_000 ? 4 : 2)}`;
  // 1 unit = 10 micro-dollars of credit value.
  const periodValueMicro = ai.periodCreditUnits * 10;

  return (
    <PageContainer>
      <PageHeader
        title={tenant.name}
        description={<span className="inline-flex items-center gap-2"><TenantStatusBadge status={tenant.status} /> /app/{tenant.slug}</span>}
      />
      {sp.impersonate === "required" && (
        <p role="status" className="mb-6 rounded-md border border-warning/30 bg-warning-subtle px-4 py-3 text-label text-warning">
          To open this business&apos;s dashboard, start audited admin access below.
        </p>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Business information</CardTitle>
            </CardHeader>
            <CardContent>
              <EditTenantForm tenant={tenant} profile={profile as Record<string, string | null> | null} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Team</CardTitle>
              <CardDescription>People who can sign in to this business&apos;s dashboard.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6">
              {members.length === 0 ? (
                <p className="text-body text-muted-foreground">No one has joined yet.</p>
              ) : (
                <Table stack>
                  <TableHeader>
                    <TableRow><TableHead>Person</TableHead><TableHead>Role</TableHead><TableHead>Joined</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {members.map((m) => (
                      <TableRow key={m.user_id}>
                        <TableCell>{m.profiles?.full_name || m.profiles?.email}<span className="block text-caption text-muted-foreground">{m.profiles?.email}</span></TableCell>
                        <TableCell>{ROLE_LABELS[m.role as MemberRole]}</TableCell>
                        <TableCell className="tabular-nums">{formatDateTime(m.created_at)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {invites.length > 0 && (
                <div>
                  <h3 className="mb-2 text-label font-medium">Pending invitations</h3>
                  <ul className="grid gap-1 text-body">
                    {invites.map((i) => (
                      <li key={i.id}>{i.email} · {ROLE_LABELS[i.role as MemberRole]} · expires {formatDateTime(i.expires_at)}</li>
                    ))}
                  </ul>
                </div>
              )}
              <InviteForm tenantId={tenant.id} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>AI usage</CardTitle>
              <CardDescription>The last 15 AI requests. Provider cost is visible to platform admins only.</CardDescription>
            </CardHeader>
            <CardContent>
              {ai.recent.length === 0 ? (
                <p className="text-body text-muted-foreground">No AI requests yet.</p>
              ) : (
                <Table stack>
                  <TableHeader>
                    <TableRow><TableHead>When</TableHead><TableHead>Feature</TableHead><TableHead>Result</TableHead><TableHead>Credits</TableHead><TableHead>Provider cost</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {ai.recent.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="tabular-nums">{formatDateTime(r.created_at)}</TableCell>
                        <TableCell>{r.feature}<span className="block text-caption text-muted-foreground">{r.model}{r.funding === "internal" ? " · paid by Nexora" : ""}</span></TableCell>
                        <TableCell>{r.status}{(r.reject_reason || r.error_code) && <span className="block text-caption text-muted-foreground">{r.reject_reason ?? r.error_code}</span>}</TableCell>
                        <TableCell className="tabular-nums">{formatCredits(r.credit_units)}</TableCell>
                        <TableCell className="tabular-nums">{r.cost_micro_usd == null ? "None" : usd(r.cost_micro_usd)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Activity</CardTitle></CardHeader>
            <CardContent><AuditTable rows={audit} showTenant={false} /></CardContent>
          </Card>
        </div>
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>AI credits</CardTitle>
              <CardDescription>
                {w?.plan_key
                  ? `${ai.plans.find((p) => p.key === w.plan_key)?.name ?? w.plan_key} plan${w.period_end ? `, renews ${formatDateTime(w.period_end)}` : ""}${w.period_source === "manual" ? " (assigned by hand)" : ""}.`
                  : "No plan yet, so AI requests are refused unless credits are added."}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body">
                <dt className="text-muted-foreground">Allowance left</dt>
                <dd className="tabular-nums">{formatCredits(w?.allowance_units ?? 0)} of {formatCredits(w?.period_granted_units ?? 0)}</dd>
                <dt className="text-muted-foreground">Added credits</dt>
                <dd className="tabular-nums">{formatCredits(ai.lotUnits)}</dd>
                <dt className="text-muted-foreground">On hold now</dt>
                <dd className="tabular-nums">{formatCredits(w?.held_units ?? 0)}</dd>
                <dt className="text-muted-foreground">This period</dt>
                <dd className="tabular-nums">{formatCredits(ai.periodCreditUnits)} credits ({usd(periodValueMicro)}) for {usd(ai.periodCostMicroUsd)} of Claude</dd>
              </dl>
              <AiPeriodForm tenantId={tenant.id} current={w?.plan_key ?? null} plans={ai.plans.map((p) => ({ key: p.key, name: p.name, credits: formatCredits(p.ai_monthly_units) }))} />
              <AiAdjustForm tenantId={tenant.id} />
              <div className="grid gap-2">
                {ai.settings && !ai.settings.enabled && <p className="text-label text-muted-foreground">The business has switched its own AI off.</p>}
                {ai.settings?.platform_disabled && ai.settings.platform_disabled_reason && (
                  <p className="text-label text-muted-foreground">Switched off by Nexora: {ai.settings.platform_disabled_reason}</p>
                )}
                <AiSwitchForm tenantId={tenant.id} disabled={Boolean(ai.settings?.platform_disabled)} label={`for ${tenant.name}`} />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Support access</CardTitle>
              <CardDescription>Open this business&apos;s dashboard as its owner.</CardDescription>
            </CardHeader>
            <CardContent><ImpersonateForm tenant={tenant} /></CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{tenant.status === "active" ? "Suspend account" : "Reactivate account"}</CardTitle>
              {tenant.status_reason && <CardDescription>Reason on file: {tenant.status_reason}</CardDescription>}
            </CardHeader>
            <CardContent><StatusForm tenant={tenant} /></CardContent>
          </Card>
          <Card className="border-destructive/40">
            <CardHeader>
              <CardTitle>Delete business</CardTitle>
              <CardDescription>Removes the business from Nexora for good.</CardDescription>
            </CardHeader>
            <CardContent><DeleteTenantForm tenant={tenant} /></CardContent>
          </Card>
        </div>
      </div>
    </PageContainer>
  );
}
