import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Settings2 } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { dueState, formatDay, formatMoney } from "@/lib/crm";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import * as crm from "@/server/services/crm";
import { DeleteTaskButton, TaskToggle } from "../contacts/crm-forms";
import { PipelineBoard, type BoardCard } from "./board";

export const metadata: Metadata = { title: "Leads" };

const DUE_TONE: Record<string, StatusTone> = { overdue: "danger", today: "warning", upcoming: "neutral", none: "neutral" };

function age(iso: string, now: Date) {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "1 day" : `${days} days`;
}

export default async function LeadsPage({ params }: PageProps<"/app/[tenant]/leads">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) {
    return <SectionPlaceholder segment="leads" plannedFeatures={["pipeline board", "custom stages", "lead source tracking", "follow-up reminders"]} />;
  }
  const tz = ctx.tenant.timezone;
  const canEdit = roleAtLeast(ctx.role, "staff") && ctx.canWrite;
  const isAdmin = roleAtLeast(ctx.role, "admin");
  const pipeline = await crm.getDefaultPipeline(ctx.tenant.id);
  const [leads, tasks, members] = await Promise.all([
    pipeline ? crm.listBoardLeads(ctx.tenant.id, pipeline.pipeline.id) : Promise.resolve([]),
    crm.listTasks(ctx.tenant.id, { openOnly: true, limit: 50 }),
    crm.listMembers(ctx.tenant.id),
  ]);
  const messages = await crm.latestLeadMessages(ctx.tenant.id, leads.map((l) => l.id));
  const now = new Date();
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  const cards: BoardCard[] = leads.map((l) => ({
    id: l.id,
    stageId: l.stage_id,
    position: l.position,
    title: l.title,
    valueCents: l.value_cents,
    service: l.service,
    contactId: l.contact_id,
    contactName: l.contact?.name ?? "Contact",
    assignee: l.assigned_to ? (memberName.get(l.assigned_to) ?? null) : null,
    age: age(l.created_at, now),
    message: messages.get(l.id) ?? null,
  }));
  const openIds = new Set(pipeline?.stages.filter((s) => s.kind === "open").map((s) => s.id));
  const open = leads.filter((l) => openIds.has(l.stage_id));
  const openValue = open.reduce((sum, l) => sum + (l.value_cents ?? 0), 0);
  const followUps = tasks.filter((t) => dueState(t.due_at, now, tz) !== "upcoming" || new Date(t.due_at!).getTime() - now.getTime() < 7 * 86_400_000);

  return (
    <PageContainer>
      <PageHeader
        title="Leads"
        description={
          open.length
            ? `${open.length} open ${open.length === 1 ? "lead" : "leads"}${openValue ? `, worth ${formatMoney(openValue, { whole: true })}` : ""}.`
            : "Track every job from first call to booked."
        }
        actions={
          <>
            {isAdmin && pipeline && <Button asChild variant="outline"><Link href={`/app/${slug}/leads/stages`}><Settings2 className="size-4" aria-hidden /> Edit stages</Link></Button>}
            {canEdit && <Button asChild><Link href={`/app/${slug}/contacts/new`}><Plus className="size-4" aria-hidden /> Add lead</Link></Button>}
          </>
        }
      />

      {!pipeline ? (
        <EmptyState title="Your pipeline isn't set up" description="Ask Nexora support to create your default pipeline." />
      ) : (
        <div className="grid gap-6">
          {leads.length === 0 && (
            <p className="rounded-lg border border-dashed px-4 py-3 text-label text-muted-foreground">
              No leads yet. {canEdit ? <>Use <Link href={`/app/${slug}/contacts/new`} className="underline">Add lead</Link> to add one.</> : null} Website form messages will appear here once the contact form is connected.
            </p>
          )}
          <PipelineBoard slug={slug} stages={pipeline.stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))} cards={cards} canMove={canEdit} />

          <Card className="max-w-3xl">
            <CardHeader>
              <CardTitle>Follow-ups</CardTitle>
              <CardDescription>Overdue, due today and the next 7 days. Add follow-ups from a contact’s page.</CardDescription>
            </CardHeader>
            <CardContent>
              {followUps.length === 0 ? (
                <p className="text-label text-muted-foreground">Nothing due. Nice.</p>
              ) : (
                <ul className="grid gap-3">
                  {followUps.map((t) => {
                    const state = dueState(t.due_at, now, tz);
                    return (
                      <li key={t.id} className="flex items-start gap-3">
                        {canEdit && <TaskToggle slug={slug} taskId={t.id} done={false} title={t.title} />}
                        <div className="min-w-0 flex-1">
                          <p>{t.title}</p>
                          <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                            {t.due_at && <StatusBadge tone={DUE_TONE[state]}>{state === "overdue" ? `Overdue, ${formatDay(t.due_at, tz, now)}` : state === "today" ? "Due today" : `Due ${formatDay(t.due_at, tz, now)}`}</StatusBadge>}
                            {t.contact && <Link href={`/app/${slug}/contacts/${t.contact.id}`} className="underline">{t.contact.name}</Link>}
                            {t.assigned_to && memberName.get(t.assigned_to) && <span>For {memberName.get(t.assigned_to)}</span>}
                          </p>
                        </div>
                        {canEdit && <DeleteTaskButton slug={slug} taskId={t.id} title={t.title} />}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </PageContainer>
  );
}
