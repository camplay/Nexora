import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarPlus, Mail, MessageSquare, Phone } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { dueState, formatDateTime, formatDay, formatMoney, formatPhone, NOTE_TYPE_LABELS, SOURCE_LABELS, type ContactSource, type NoteType } from "@/lib/crm";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import * as crm from "@/server/services/crm";
import * as booking from "@/server/services/booking";
import { aiConfigured } from "@/server/services/ai";
import { NextStepCard } from "../../ai/forms";
import { formatTimeInZone, STATUS_LABELS } from "@/lib/booking";
import { STATUS_TONE } from "../../appointments/tabs";
import {
  ContactForm,
  DeleteActivityButton,
  DeleteContactButton,
  DeleteTaskButton,
  LeadEditForm,
  NewLeadForm,
  NoteForm,
  TaskForm,
  TaskToggle,
} from "../crm-forms";

// "Suggest next step" runs one AI request.
export const maxDuration = 60;

export const metadata: Metadata = { title: "Contact" };

const KIND_TONE: Record<string, StatusTone> = { open: "info", won: "success", lost: "neutral" };
const DUE_TONE: Record<string, StatusTone> = { overdue: "danger", today: "warning", upcoming: "neutral" };

export default async function ContactPage({ params }: PageProps<"/app/[tenant]/contacts/[contactId]">) {
  const { tenant: slug, contactId } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx || !/^[0-9a-f-]{36}$/i.test(contactId)) notFound();
  const contact = await crm.getContact(ctx.tenant.id, contactId);
  if (!contact) notFound();

  const tz = ctx.tenant.timezone;
  const canEdit = roleAtLeast(ctx.role, "staff") && ctx.canWrite;
  const isAdmin = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const [leads, activities, tasks, pipeline, members, appointments] = await Promise.all([
    crm.listContactLeads(ctx.tenant.id, contact.id),
    crm.listActivities(ctx.tenant.id, contact.id),
    crm.listTasks(ctx.tenant.id, { contactId: contact.id }),
    crm.getDefaultPipeline(ctx.tenant.id),
    canEdit ? crm.listMembers(ctx.tenant.id) : Promise.resolve([]),
    booking.listContactAppointments(ctx.tenant.id, contactId),
  ]);
  const stages = pipeline?.stages ?? [];
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  const now = new Date();
  const base = `/app/${slug}`;

  return (
    <PageContainer>
      <PageHeader
        title={contact.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{SOURCE_LABELS[contact.source as ContactSource] ?? contact.source}</span>
            <span aria-hidden>·</span>
            <span>Added {formatDay(contact.created_at, tz, now)}</span>
            {contact.tags.map((t) => <Badge key={t} variant="muted">{t}</Badge>)}
          </span>
        }
        actions={
          <>
            {contact.phone && <Button asChild variant="outline"><a href={`tel:${contact.phone}`}><Phone className="size-4" aria-hidden /> Call</a></Button>}
            {contact.phone && <Button asChild variant="outline"><a href={`sms:${contact.phone}`}><MessageSquare className="size-4" aria-hidden /> Text</a></Button>}
            {contact.email && <Button asChild variant="outline"><a href={`mailto:${contact.email}`}><Mail className="size-4" aria-hidden /> Email</a></Button>}
            {canEdit && <Button asChild variant="outline"><Link href={`${base}/appointments/new?contact=${contact.id}`}><CalendarPlus className="size-4" aria-hidden /> Book</Link></Button>}
            <Button asChild variant="ghost"><Link href={`${base}/contacts`}><ArrowLeft className="size-4" aria-hidden /> Contacts</Link></Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid min-w-0 content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Leads</CardTitle>
              <CardDescription>Jobs for this person and where each one stands in your <Link href={`${base}/leads`} className="underline">pipeline</Link>.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {leads.length === 0 && <p className="text-label text-muted-foreground">No leads yet.</p>}
              {leads.map((l) => {
                const stage = stageById.get(l.stage_id);
                const leadMessages = activities.filter((a) => a.lead_id === l.id && a.type === "form" && a.body);
                return (
                  <details key={l.id} className="group rounded-lg border" open={leads.length === 1}>
                    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 p-3 [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0 flex-1 font-medium">{l.title}</span>
                      {l.value_cents != null && <span className="text-label tabular-nums">{formatMoney(l.value_cents)}</span>}
                      {stage && <StatusBadge tone={KIND_TONE[stage.kind]}>{stage.name}</StatusBadge>}
                      {l.assigned_to && memberName.get(l.assigned_to) && <span className="text-caption text-muted-foreground">{memberName.get(l.assigned_to)}</span>}
                    </summary>
                    <div className="border-t p-3">
                      {leadMessages.length > 0 && (
                        <div className="mb-4 grid gap-2">
                          <p className="text-caption text-muted-foreground">{leadMessages.length === 1 ? "Their message" : "Their messages"}</p>
                          {leadMessages.map((a) => (
                            <blockquote key={a.id} className="rounded-md border-l-2 border-highlight bg-muted/50 px-3 py-2">
                              <p className="whitespace-pre-wrap break-words">{a.body}</p>
                              <footer className="mt-1 text-caption text-muted-foreground">{formatDateTime(a.created_at, tz, now)}</footer>
                            </blockquote>
                          ))}
                        </div>
                      )}
                      <dl className="mb-4 grid grid-cols-2 gap-2 text-label sm:grid-cols-3">
                        {l.service && <div><dt className="text-caption text-muted-foreground">Service</dt><dd>{l.service}</dd></div>}
                        <div><dt className="text-caption text-muted-foreground">Opened</dt><dd>{formatDay(l.created_at, tz, now)}</dd></div>
                        {l.closed_at && <div><dt className="text-caption text-muted-foreground">Closed</dt><dd>{formatDay(l.closed_at, tz, now)}</dd></div>}
                        {l.source_page && <div className="col-span-full"><dt className="text-caption text-muted-foreground">From page</dt><dd className="break-all">{l.source_page}</dd></div>}
                      </dl>
                      {canEdit && <LeadEditForm slug={slug} lead={l} stages={stages} members={members} canDelete={isAdmin} />}
                    </div>
                  </details>
                );
              })}
              {canEdit && stages.length > 0 && (
                <details className="rounded-lg border border-dashed">
                  <summary className="cursor-pointer p-3 text-label font-medium">Add a lead</summary>
                  <div className="border-t p-3">
                    <NewLeadForm slug={slug} contactId={contact.id} stages={stages} members={members} />
                  </div>
                </details>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Timeline</CardTitle>
              <CardDescription>Notes, calls and every change to this person’s leads, newest first.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              {canEdit && <NoteForm slug={slug} contactId={contact.id} />}
              {activities.length === 0 ? (
                <p className="text-label text-muted-foreground">Nothing here yet.</p>
              ) : (
                <ol className="grid gap-0">
                  {activities.map((a) => {
                    const own = a.actor_id === ctx.profile.id;
                    const deletable = canEdit && ["note", "call", "email", "sms"].includes(a.type) && (own || isAdmin);
                    const who = a.actor?.full_name || a.actor?.email;
                    return (
                      <li key={a.id} className="relative grid gap-1 border-l py-3 pl-5 before:absolute before:top-4.5 before:-left-[5px] before:size-2.5 before:rounded-full before:border-2 before:border-card before:bg-muted-foreground/60">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {a.type === "ai" && <StatusBadge tone="active">AI</StatusBadge>}
                          <span className="text-label font-medium">{activityTitle(a, tz, now)}</span>
                          <span className="text-caption text-muted-foreground">
                            {formatDateTime(a.created_at, tz, now)}
                            {who && a.type !== "ai" && ` · ${who}`}
                          </span>
                          {deletable && <span className="ml-auto"><DeleteActivityButton slug={slug} contactId={contact.id} activityId={a.id} /></span>}
                        </div>
                        {a.body && ["note", "call", "email", "sms", "form", "ai"].includes(a.type) && (
                          <p className="whitespace-pre-wrap break-words text-body">{a.body}</p>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid min-w-0 content-start gap-6">
          {canEdit && aiConfigured() && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">Next step <StatusBadge tone="active">AI</StatusBadge></CardTitle>
                <CardDescription>AI reads this customer&apos;s history and suggests what to do next.</CardDescription>
              </CardHeader>
              <CardContent><NextStepCard slug={slug} contactId={contact.id} /></CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Appointments</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {appointments.length === 0 && <p className="text-label text-muted-foreground">No appointments.</p>}
              {appointments.length > 0 && (
                <ul className="grid gap-2">
                  {appointments.slice(0, 10).map((ap) => (
                    <li key={ap.id}>
                      <Link href={`${base}/appointments/${ap.id}`} className="grid gap-0.5 rounded-md border p-2.5 transition-colors hover:bg-muted/50">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-label font-medium">{ap.service_name}</span>
                          <StatusBadge tone={STATUS_TONE[ap.status]}>{STATUS_LABELS[ap.status]}</StatusBadge>
                        </span>
                        <span className="text-caption text-muted-foreground">{formatDay(ap.starts_at, tz, now)}, {formatTimeInZone(ap.starts_at, tz)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {canEdit && <Button asChild variant="outline" className="w-fit"><Link href={`${base}/appointments/new?contact=${contact.id}`}><CalendarPlus className="size-4" aria-hidden /> Book appointment</Link></Button>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Follow-ups</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              {tasks.length === 0 && <p className="text-label text-muted-foreground">No follow-ups.</p>}
              {tasks.length > 0 && (
                <ul className="grid gap-2">
                  {tasks.map((t) => {
                    const state = t.done_at ? "none" : dueState(t.due_at, now, tz);
                    return (
                      <li key={t.id} className="flex items-start gap-3">
                        {canEdit && <TaskToggle slug={slug} taskId={t.id} done={!!t.done_at} title={t.title} />}
                        <div className="min-w-0 flex-1">
                          <p className={t.done_at ? "text-muted-foreground line-through" : undefined}>{t.title}</p>
                          <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                            {t.due_at && state !== "none" && <StatusBadge tone={DUE_TONE[state]}>{state === "overdue" ? "Overdue" : state === "today" ? "Due today" : `Due ${formatDay(t.due_at, tz, now)}`}</StatusBadge>}
                            {t.due_at && state === "none" && `Due ${formatDay(t.due_at, tz, now)}`}
                            {t.assigned_to && memberName.get(t.assigned_to) && <span>For {memberName.get(t.assigned_to)}</span>}
                          </p>
                        </div>
                        {canEdit && <DeleteTaskButton slug={slug} taskId={t.id} title={t.title} />}
                      </li>
                    );
                  })}
                </ul>
              )}
              {canEdit && (
                <details className="rounded-lg border border-dashed">
                  <summary className="cursor-pointer p-3 text-label font-medium">Add a follow-up</summary>
                  <div className="border-t p-3"><TaskForm slug={slug} contactId={contact.id} members={members} /></div>
                </details>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
              {!canEdit && (
                <CardDescription>
                  {[formatPhone(contact.phone), contact.email, contact.address].filter(Boolean).join(" · ") || "No contact details."}
                </CardDescription>
              )}
            </CardHeader>
            {canEdit && (
              <CardContent>
                <ContactForm slug={slug} contact={contact} />
              </CardContent>
            )}
          </Card>

          {isAdmin && (
            <Card>
              <CardHeader>
                <CardTitle>Delete contact</CardTitle>
                <CardDescription>Removes this person with their leads, notes and follow-ups.</CardDescription>
              </CardHeader>
              <CardContent><DeleteContactButton slug={slug} contactId={contact.id} name={contact.name} /></CardContent>
            </Card>
          )}
        </div>
      </div>
    </PageContainer>
  );
}

const APPOINTMENT_EVENTS: Record<string, string> = {
  booked: "Booked",
  rescheduled: "Rescheduled",
  cancelled: "Cancelled",
  completed: "Completed",
  no_show: "No-show",
  restored: "Back on the calendar",
};

const AI_ACTIVITY: Record<string, string> = {
  "task.create": "Task added by AI",
  "lead.create": "Lead opened by AI",
  "contact.note": "Note added by AI",
  "contact.tag": "Tagged by AI",
  "contact.update": "Details updated by AI",
  "lead.move": "Lead moved by AI",
  "sms.send": "Text sent by AI",
  "reply.draft": "Reply drafted by AI",
};

function activityTitle(a: crm.ActivityRow, tz: string, now: Date) {
  const m = a.meta as Record<string, string | undefined>;
  switch (a.type) {
    case "appointment": {
      const when = m.starts_at ? ` for ${formatDay(m.starts_at, tz, now)}, ${formatTimeInZone(m.starts_at, tz)}` : "";
      const how = m.event === "booked" && m.source === "website" ? " online" : "";
      return `${APPOINTMENT_EVENTS[m.event ?? ""] ?? "Appointment"}${how}: ${a.body ?? "appointment"}${m.event === "cancelled" ? "" : when}${m.reason ? ` (${m.reason})` : ""}`;
    }
    case "created":
      return `New lead: ${a.body ?? ""}${m.stage ? ` (${m.stage})` : ""}`;
    case "stage_change":
      return `${a.body ?? "Lead"} moved from ${m.from ?? "?"} to ${m.to ?? "?"}`;
    case "form":
      return `Website form${m.page ? ` on ${m.page}` : ""}`;
    case "ai":
      return `${AI_ACTIVITY[m.action_type ?? ""] ?? "Done by AI"}${String(m.autonomous) === "true" ? " automatically" : m.approved_by_name ? `, approved by ${m.approved_by_name}` : ""}`;
    default:
      return NOTE_TYPE_LABELS[a.type as NoteType] ?? a.type;
  }
}
