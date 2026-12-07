import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { listAuditLog } from "@/server/services/tenants";
import { AuditTable } from "../audit-table";

export const metadata = { title: "Audit log" };

export default async function AuditPage() {
  const rows = await listAuditLog({ limit: 200 });
  return (
    <PageContainer>
      <PageHeader title="Audit log" description="Sensitive actions across every business, newest first. Entries can't be edited or deleted." />
      <Card>
        <CardContent>
          <AuditTable rows={rows} />
        </CardContent>
      </Card>
    </PageContainer>
  );
}
