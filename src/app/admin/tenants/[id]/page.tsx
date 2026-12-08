import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROLE_LABELS, type MemberRole } from "@/server/auth/roles";
import { getBusinessProfile, getTenantById, listAuditLog, listMembers, listPendingInvitations } from "@/server/services/tenants";
import { AuditTable } from "../../audit-table";
import { TenantStatusBadge, formatDateTime } from "../../status";
import { EditTenantForm, ImpersonateForm, InviteForm, StatusForm } from "./forms";

export const metadata = { title: "Business" };

export default async function TenantDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ impersonate?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const tenant = await getTenantById(id);
  if (!tenant) notFound();
  const [profile, members, invites, audit] = await Promise.all([
    getBusinessProfile(id),
    listMembers(id),
    listPendingInvitations(id),
    listAuditLog({ tenantId: id, limit: 25 }),
  ]);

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
            <CardHeader><CardTitle>Activity</CardTitle></CardHeader>
            <CardContent><AuditTable rows={audit} showTenant={false} /></CardContent>
          </Card>
        </div>
        <div className="grid content-start gap-6">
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
        </div>
      </div>
    </PageContainer>
  );
}
