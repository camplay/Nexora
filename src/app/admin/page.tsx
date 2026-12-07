import Link from "next/link";
import { Plus } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { listAuditLog, listTenants } from "@/server/services/tenants";
import { AuditTable } from "./audit-table";

export const metadata = { title: "Overview" };

export default async function AdminOverviewPage() {
  const [tenants, audit] = await Promise.all([listTenants(), listAuditLog({ limit: 10 })]);
  const count = (s: string) => tenants.filter((t) => t.status === s).length;
  const stats = [
    { label: "Active businesses", value: count("active") },
    { label: "Suspended", value: count("suspended") },
    { label: "Cancelled", value: count("cancelled") },
    { label: "Total", value: tenants.length },
  ];
  return (
    <PageContainer>
      <PageHeader
        title="Platform overview"
        description="Revenue, leads, appointments and SMS usage appear here as those phases ship."
        actions={
          <Button asChild>
            <Link href="/admin/tenants/new"><Plus /> New business</Link>
          </Button>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardHeader>
              <CardDescription>{s.label}</CardDescription>
              <CardTitle className="text-display tabular-nums">{s.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>
            The last 10 audited actions. <Link href="/admin/audit" className="underline underline-offset-4">See all</Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AuditTable rows={audit} />
        </CardContent>
      </Card>
    </PageContainer>
  );
}
