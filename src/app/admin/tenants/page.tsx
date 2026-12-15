import Link from "next/link";
import { Building2, Plus } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listTenants } from "@/server/services/tenants";
import { StatusBadge } from "@/components/ui/status-badge";
import { TenantStatusBadge, formatDateTime } from "../status";

export const metadata = { title: "Businesses" };

export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ deleted?: string; leftover?: string }> }) {
  const [tenants, sp] = await Promise.all([listTenants(), searchParams]);
  const newButton = (
    <Button asChild>
      <Link href="/admin/tenants/new"><Plus /> New business</Link>
    </Button>
  );
  return (
    <PageContainer>
      <PageHeader title="Businesses" description="Every business account on Nexora." actions={newButton} />
      {sp.deleted && (
        <p role="status" className="mb-6 rounded-md border bg-card px-4 py-3 text-label">
          {sp.deleted} was deleted.{sp.leftover ? ` Still to remove by hand: ${sp.leftover}.` : ""}
        </p>
      )}
      {tenants.length === 0 ? (
        <EmptyState icon={Building2} title="No businesses yet" description="Create the first business account to get started." action={newButton} />
      ) : (
        <Card>
          <CardContent>
            <Table stack>
              <TableHeader>
                <TableRow>
                  <TableHead>Business</TableHead>
                  <TableHead>Industry</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tenants.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>
                      <Link href={`/admin/tenants/${t.id}`} className="font-medium underline-offset-4 hover:underline">{t.name}</Link>
                      <span className="block text-caption text-muted-foreground">/{t.slug}</span>
                    </TableCell>
                    <TableCell>{t.industry ?? "—"}</TableCell>
                    <TableCell>
                      <span className="flex flex-wrap gap-2">
                        <TenantStatusBadge status={t.status} />
                        {t.is_demo && <StatusBadge tone="info">Demo</StatusBadge>}
                      </span>
                    </TableCell>
                    <TableCell className="tabular-nums">{formatDateTime(t.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </PageContainer>
  );
}
