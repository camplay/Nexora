import Link from "next/link";
import { Plus } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { listAuditLog, listTenants } from "@/server/services/tenants";
import { getMfaStatus } from "@/server/auth/session";
import { AuditTable } from "./audit-table";
import { AiSwitchForm } from "./tenants/[id]/ai-forms";
import { getPlatformAiEnabled } from "@/server/services/ai-admin";

export const metadata = { title: "Overview" };

export default async function AdminOverviewPage() {
  const [tenants, audit, mfa, aiOn] = await Promise.all([listTenants(), listAuditLog({ limit: 10 }), getMfaStatus(), getPlatformAiEnabled()]);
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
      {!mfa.enrolled && (
        <Card className="mb-4 border-highlight/40">
          <CardHeader>
            <CardTitle>Turn on two-step sign-in</CardTitle>
            <CardDescription>
              Your account can open every business. Add a code from an authenticator app so a stolen password alone can&apos;t get in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline"><Link href="/mfa?next=/admin">Set it up</Link></Button>
          </CardContent>
        </Card>
      )}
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
          <CardTitle>AI for every business</CardTitle>
          <CardDescription>
            {aiOn ? "AI is on. Turning it off stops every AI request on the platform at once." : "AI is off for every business."}
          </CardDescription>
        </CardHeader>
        <CardContent><AiSwitchForm tenantId="all" disabled={!aiOn} label="for everyone" /></CardContent>
      </Card>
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
