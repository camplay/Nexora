import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { formatPhone } from "@/lib/crm";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { twilioConfigured } from "@/server/integrations/twilio";
import * as messaging from "@/server/services/messaging";
import { AdminAccountForm, ChoicesForm } from "../forms";

export const metadata: Metadata = { title: "Texting settings" };

const REG: Record<string, { label: string; tone: StatusTone }> = {
  not_started: { label: "Not started", tone: "neutral" },
  pending: { label: "In review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  failed: { label: "Rejected", tone: "danger" },
};

export default async function TextingSettingsPage({ params }: PageProps<"/app/[tenant]/conversations/settings">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx || !roleAtLeast(ctx.role, "admin")) notFound();
  const [account, usage] = await Promise.all([messaging.getAccount(ctx.tenant.id), messaging.monthUsage(ctx.tenant.id)]);
  const editable = ctx.canWrite;
  const platformAdmin = ctx.profile.is_platform_admin;

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="Texting settings"
        actions={<Button asChild variant="ghost"><Link href={`/app/${slug}/conversations`}><ArrowLeft className="size-4" aria-hidden /> Conversations</Link></Button>}
      />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Your texting number</CardTitle>
            <CardDescription>
              US carriers require every business that texts customers to be registered (A2P 10DLC). Nexora handles the registration; texts go out once both steps are approved.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 text-label sm:grid-cols-4">
              <div><dt className="text-caption text-muted-foreground">Number</dt><dd className="font-medium">{account?.phone_number ? formatPhone(account.phone_number) : "Not assigned"}</dd></div>
              <div><dt className="text-caption text-muted-foreground">Texting</dt><dd><StatusBadge tone={account?.status === "active" ? (twilioConfigured() ? "success" : "warning") : "neutral"}>{account?.status === "active" ? (twilioConfigured() ? "On" : "Test mode") : account?.status === "suspended" ? "Paused" : "Off"}</StatusBadge></dd></div>
              <div><dt className="text-caption text-muted-foreground">Brand registration</dt><dd><StatusBadge tone={REG[account?.a2p_brand_status ?? "not_started"].tone}>{REG[account?.a2p_brand_status ?? "not_started"].label}</StatusBadge></dd></div>
              <div><dt className="text-caption text-muted-foreground">Campaign registration</dt><dd><StatusBadge tone={REG[account?.a2p_campaign_status ?? "not_started"].tone}>{REG[account?.a2p_campaign_status ?? "not_started"].label}</StatusBadge></dd></div>
            </dl>
            <p className="mt-4 text-label text-muted-foreground">
              This month: {usage.texts} {usage.texts === 1 ? "text" : "texts"} ({usage.segments} billable {usage.segments === 1 ? "part" : "parts"}){usage.simulated ? `, ${usage.simulated} in test mode` : ""}
              {account ? ` of ${account.monthly_limit.toLocaleString()} allowed.` : "."}
            </p>
          </CardContent>
        </Card>

        {account && (
          <Card>
            <CardHeader>
              <CardTitle>Automatic texts</CardTitle>
              <CardDescription>Every automatic text names your business and tells people how to stop texts.</CardDescription>
            </CardHeader>
            <CardContent>{editable ? <ChoicesForm slug={slug} v={account} /> : null}</CardContent>
          </Card>
        )}

        {platformAdmin && (
          <Card className="border-dashed">
            <CardHeader>
              <CardTitle>Nexora admin: texting account</CardTitle>
              <CardDescription>Only Nexora admins see this. Connect the Twilio number for this business and record its registration.</CardDescription>
            </CardHeader>
            <CardContent><AdminAccountForm slug={slug} v={account} /></CardContent>
          </Card>
        )}
      </div>
    </PageContainer>
  );
}
