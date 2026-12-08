import type { Metadata } from "next";
import { CheckCheck } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { roleAtLeast } from "@/server/auth/roles";
import * as aiActions from "@/server/services/ai-actions";
import { AiTabs } from "../forms";
import { ActionCard, DemoPlaceholder, aiPageContext, canApprove } from "../shared";

export const metadata: Metadata = { title: "AI approvals" };

// Approving runs the action in this request.
export const maxDuration = 60;

export default async function AiApprovalsPage({ params }: PageProps<"/app/[tenant]/ai/approvals">) {
  const { tenant: slug } = await params;
  const ctx = await aiPageContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const staff = roleAtLeast(ctx.role, "staff");
  const [settings, open] = await Promise.all([
    aiActions.getAutonomySettings(ctx.tenant.id),
    staff ? aiActions.listOpenActions(ctx.tenant.id) : Promise.resolve([]),
  ]);
  const types = new Map(settings.types.map((t) => [t.key, t]));
  const waiting = open.filter((a) => a.mode !== "advisory");
  const mine = waiting.filter((a) => canApprove(ctx.role, types.get(a.action_type)));
  const others = waiting.length - mine.length;

  return (
    <PageContainer>
      <PageHeader title="AI" description="Actions AI prepared that need a person to approve them. Unapproved actions expire after 3 days." />
      <AiTabs approvals={mine.length} />
      {!staff ? (
        <EmptyState icon={CheckCheck} title="Approvals are for your team" description="Staff, admins and owners approve AI actions." />
      ) : mine.length === 0 ? (
        <EmptyState
          icon={CheckCheck}
          title="Nothing waiting for you"
          description={others > 0
            ? `${others === 1 ? "1 action needs" : `${others} actions need`} an admin or owner to approve.`
            : "When AI prepares something that needs your OK, like a text to a customer, it waits here."}
        />
      ) : (
        <div className="grid gap-3">
          {mine.map((a) => (
            <ActionCard key={a.id} action={a} type={types.get(a.action_type)} slug={slug} timeZone={ctx.tenant.timezone}
              role={ctx.role} canWrite={ctx.canWrite} approveLabel={a.action_type === "reply.draft" ? "Keep draft" : "Approve and do it"} />
          ))}
          {others > 0 && (
            <p className="text-label text-muted-foreground">
              {others === 1 ? "1 more action needs" : `${others} more actions need`} an admin or owner to approve.
            </p>
          )}
        </div>
      )}
    </PageContainer>
  );
}
