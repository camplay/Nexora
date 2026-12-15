import type { Metadata } from "next";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getWorkspaceContext } from "@/lib/workspace";
import { ROLE_LABELS, roleAtLeast, type MemberRole } from "@/server/auth/roles";
import { getBusinessProfile, listMembers, listPendingInvitations } from "@/server/services/tenants";
import { AiSwitchForm, BusinessForm, InviteStaffForm, MemberRoleControl, NotificationPrefsForm, RemoveMemberButton } from "./forms";
import { NOTIFICATION_KINDS, NOTIFICATION_LABELS } from "@/lib/notifications";
import { getMutedKinds } from "@/server/services/notifications";
import { formatCredits } from "@/server/ai/credits";
import { getAiBalance } from "@/server/ai/wallet";
import { SettingsTabs } from "./tabs";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) {
    return <SectionPlaceholder segment="settings" plannedFeatures={["business details", "team and permissions", "notifications", "billing", "integrations"]} />;
  }

  const isAdmin = roleAtLeast(ctx.role, "admin");
  const isOwner = roleAtLeast(ctx.role, "owner");
  const isStaff = roleAtLeast(ctx.role, "staff");
  const [profile, members, invites, ai, muted] = await Promise.all([
    getBusinessProfile(ctx.tenant.id),
    listMembers(ctx.tenant.id),
    isAdmin ? listPendingInvitations(ctx.tenant.id) : Promise.resolve([]),
    getAiBalance(ctx.tenant.id),
    isStaff ? getMutedKinds(ctx.tenant.id, ctx.profile.id) : Promise.resolve([]),
  ]);
  const myKinds = NOTIFICATION_KINDS.filter((k) => roleAtLeast(ctx.role, NOTIFICATION_LABELS[k].minRole))
    .map((k) => ({ key: k, ...NOTIFICATION_LABELS[k] }));
  const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: ctx.tenant.timezone });

  return (
    <PageContainer>
      <PageHeader title="Settings" description="Business details, your team and your notifications. Billing and integrations arrive in later phases." />
      <SettingsTabs slug={slug} current="general" />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Business information</CardTitle>
            <CardDescription>{isAdmin && ctx.canWrite ? "Used on your website and in messages to customers." : "Only owners and admins can change these."}</CardDescription>
          </CardHeader>
          <CardContent>
            <BusinessForm slug={slug} name={ctx.tenant.name} profile={profile as Record<string, string | null> | null} editable={isAdmin && ctx.canWrite} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Team</CardTitle>
            <CardDescription>Owners manage billing and roles. Admins manage settings and invite staff. Staff work with customers. Viewers can only look.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            <Table stack>
              <TableHeader>
                <TableRow><TableHead>Person</TableHead><TableHead>Role</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {members.map((m) => {
                  const name = m.profiles?.full_name || m.profiles?.email || "Team member";
                  const isSelf = m.user_id === ctx.profile.id;
                  const role = m.role as MemberRole;
                  const canRemove = ctx.canWrite && !isSelf && (isOwner || (isAdmin && !roleAtLeast(role, "admin")));
                  return (
                    <TableRow key={m.user_id}>
                      <TableCell>{name}{isSelf && " (you)"}<span className="block text-caption text-muted-foreground">{m.profiles?.email}</span></TableCell>
                      <TableCell>
                        <MemberRoleControl slug={slug} userId={m.user_id} role={role} label={ROLE_LABELS[role]} canChange={isOwner && ctx.canWrite && !isSelf} />
                      </TableCell>
                      <TableCell className="text-right">{canRemove && <RemoveMemberButton slug={slug} userId={m.user_id} name={name} />}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {invites.length > 0 && (
              <div>
                <h3 className="mb-2 text-label font-medium">Pending invitations</h3>
                <ul className="grid gap-1 text-body">
                  {invites.map((i) => <li key={i.id}>{i.email} · {ROLE_LABELS[i.role as MemberRole]}</li>)}
                </ul>
              </div>
            )}
            {isAdmin && ctx.canWrite && <InviteStaffForm slug={slug} canInviteOwner={isOwner} />}
          </CardContent>
        </Card>
        {isStaff && (
          <Card>
            <CardHeader>
              <CardTitle>Your notifications</CardTitle>
              <CardDescription>What shows up in the bell at the top of the screen. These choices are yours only.</CardDescription>
            </CardHeader>
            <CardContent>
              <NotificationPrefsForm slug={slug} kinds={myKinds} muted={muted} />
            </CardContent>
          </Card>
        )}
        {ai && (
          <Card>
            <CardHeader>
              <CardTitle>AI</CardTitle>
              <CardDescription>
                {ai.enabled
                  ? "AI features use credits from your plan's monthly allowance first, then any added credits. Nothing is ever charged automatically."
                  : ai.switchedOffByBusiness
                    ? "AI is switched off for this business. Nothing AI-powered will run."
                    : "AI is paused by Nexora right now."}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-body">
                <dt className="text-muted-foreground">Credits available</dt>
                <dd className="tabular-nums">{formatCredits(ai.availableUnits)}</dd>
                {ai.allowanceUnits != null && ai.periodGrantedUnits != null && ai.periodGrantedUnits > 0 && (
                  <>
                    <dt className="text-muted-foreground">Monthly allowance left</dt>
                    <dd className="tabular-nums">
                      {formatCredits(ai.allowanceUnits)} of {formatCredits(ai.periodGrantedUnits)}
                      {ai.periodEnd && <span className="text-muted-foreground"> · refills {dateFmt.format(new Date(ai.periodEnd))}</span>}
                    </dd>
                  </>
                )}
                {ai.lotUnits != null && ai.lotUnits > 0 && (
                  <>
                    <dt className="text-muted-foreground">Added credits</dt>
                    <dd className="tabular-nums">
                      {formatCredits(ai.lotUnits)}
                      {ai.nextLotExpiry && <span className="text-muted-foreground"> · first expiry {dateFmt.format(new Date(ai.nextLotExpiry))}</span>}
                    </dd>
                  </>
                )}
              </dl>
              {isAdmin && ctx.canWrite && (ai.enabled || ai.switchedOffByBusiness) && (
                <AiSwitchForm slug={slug} enabled={!ai.switchedOffByBusiness} canTurnOn={isOwner} />
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </PageContainer>
  );
}
