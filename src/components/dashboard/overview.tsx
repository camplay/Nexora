import Link from "next/link";
import { ArrowRight, CalendarDays, CheckCircle2, Circle, ClipboardList, MessageSquare, Sparkles } from "lucide-react";
import { BarList } from "@/components/charts/bar-list";
import { DayColumns } from "@/components/charts/day-columns";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { activityShowsBody, activityTitle } from "@/lib/activity";
import { formatTimeInZone, STATUS_LABELS, STATUS_TONES, type AppointmentStatus } from "@/lib/booking";
import { formatDay, formatDateTime, formatMoney, formatPhone } from "@/lib/crm";
import { formatKpi, kpiChange } from "@/lib/dashboard";
import { cn } from "@/lib/utils";
import type { Attention, Performance, PipelineSnapshot, RecentActivity, SetupStep } from "@/server/services/dashboard";

/**
 * The Overview's parts. Server components only (the visits chart is the one small client
 * island), so the home screen ships almost no JavaScript. Every number comes from the
 * business's own records; empty businesses see zeros and next steps, never sample data.
 */

type Base = { basePath: string; timeZone: string };

function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 rounded-sm text-label font-medium text-info-ink hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none">
      {children} <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );
}

// ---------------------------------------------------------------- today tiles

const TILE_ICON = { calendar: CalendarDays, message: MessageSquare, task: ClipboardList, ai: Sparkles };

function TodayTile({ href, label, value, hint, icon, urgent }: { href: string; label: string; value: number; hint: string; icon: keyof typeof TILE_ICON; urgent?: boolean }) {
  const Icon = TILE_ICON[icon];
  return (
    <Link
      href={href}
      className="group grid content-start gap-1 rounded-xl border bg-card p-4 shadow-card transition-colors hover:border-border-strong focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none"
    >
      <span className="flex items-center justify-between gap-2 text-label text-muted-foreground">
        {label}
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="text-title tabular-nums">{value.toLocaleString("en-US")}</span>
      <span className={cn("text-caption", urgent && value > 0 ? "font-medium text-warning" : "text-muted-foreground")}>{hint}</span>
    </Link>
  );
}

export function TodayTiles({ data, basePath }: { data: Attention; basePath: string }) {
  const { appointmentsToday, unread, overdue, approvals } = data;
  return (
    <section aria-label="Today" className={cn("grid min-w-0 grid-cols-2 gap-3 lg:gap-4", approvals == null ? "md:grid-cols-3" : "md:grid-cols-4")}>
      <TodayTile href={`${basePath}/appointments`} icon="calendar" label="Appointments today" value={appointmentsToday.count}
        hint={appointmentsToday.count ? "See today's schedule" : "Nothing booked today"} />
      <TodayTile href={`${basePath}/conversations`} icon="message" label="Unread texts" value={unread.count} urgent
        hint={unread.count ? "Customers waiting on a reply" : "All caught up"} />
      <TodayTile href={`${basePath}/leads`} icon="task" label="Overdue tasks" value={overdue.count} urgent
        hint={overdue.count ? "Past their due date" : "Nothing overdue"} />
      {approvals != null && (
        <TodayTile href={`${basePath}/ai/approvals`} icon="ai" label="AI waiting for you" value={approvals} urgent
          hint={approvals ? "Actions to approve or dismiss" : "Nothing to approve"} />
      )}
    </section>
  );
}

// ---------------------------------------------------------------- schedule and attention

export function ScheduleCard({ data, basePath, timeZone }: { data: Attention } & Base) {
  const items = data.appointmentsToday.items;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Today&apos;s schedule</CardTitle>
        <CardDescription>{items.length ? `${data.appointmentsToday.count} appointment${data.appointmentsToday.count === 1 ? "" : "s"} today.` : "No appointments today."}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 [&>*]:min-w-0">
        {items.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {items.map((a) => (
              <li key={a.id}>
                <Link href={`${basePath}/appointments/${a.id}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none">
                  <span className="w-16 shrink-0 text-label font-semibold tabular-nums">{formatTimeInZone(a.starts_at, timeZone)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-label font-medium">{a.contact?.name ?? "No customer"}</span>
                    <span className="block truncate text-caption text-muted-foreground">{a.service_name}</span>
                  </span>
                  <StatusBadge tone={STATUS_TONES[a.status as AppointmentStatus] ?? "neutral"}>{STATUS_LABELS[a.status as AppointmentStatus] ?? a.status}</StatusBadge>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <CardLink href={`${basePath}/appointments`}>Open the calendar</CardLink>
      </CardContent>
    </Card>
  );
}

export function AttentionCard({ data, basePath, timeZone }: { data: Attention } & Base) {
  const now = new Date();
  const rows = [
    ...data.unread.items.map((c) => ({
      key: `c-${c.id}`,
      href: `${basePath}/conversations?c=${c.id}`,
      title: c.contact?.name ?? formatPhone(c.phone),
      detail: c.last_message_preview ?? "New text",
      tag: `${c.unread_count} unread`,
      when: formatDateTime(c.last_message_at, timeZone, now),
    })),
    ...data.overdue.items.map((t) => ({
      key: `t-${t.id}`,
      href: t.contact ? `${basePath}/contacts/${t.contact.id}` : `${basePath}/leads`,
      title: t.title,
      detail: t.contact ? `For ${t.contact.name}` : "Task",
      tag: "Overdue",
      when: `Due ${formatDay(t.due_at, timeZone, now)}`,
    })),
  ];
  const more = data.unread.count + data.overdue.count - rows.length;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Needs attention</CardTitle>
        <CardDescription>{rows.length ? "Unread texts and overdue tasks, most urgent first." : "You're all caught up."}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 [&>*]:min-w-0">
        {rows.length > 0 ? (
          <ul className="divide-y rounded-lg border">
            {rows.map((r) => (
              <li key={r.key}>
                <Link href={r.href} className="grid gap-0.5 px-3 py-2.5 [&>*]:min-w-0 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none">
                  <span className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-label font-medium">{r.title}</span>
                    <StatusBadge tone="warning">{r.tag}</StatusBadge>
                  </span>
                  <span className="flex items-center justify-between gap-3 text-caption text-muted-foreground">
                    <span className="min-w-0 truncate">{r.detail}</span>
                    <span className="shrink-0 tabular-nums">{r.when}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-2 text-label text-muted-foreground">
            <CheckCircle2 className="size-4 text-highlight-ink" aria-hidden /> No unread texts and no overdue tasks.
          </p>
        )}
        {more > 0 && <p className="text-caption text-muted-foreground">And {more} more.</p>}
        <div className="flex flex-wrap gap-4">
          <CardLink href={`${basePath}/conversations`}>Conversations</CardLink>
          <CardLink href={`${basePath}/leads`}>Tasks and leads</CardLink>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- performance



export function PerformanceCard({ data, basePath }: { data: Performance; basePath: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Last {data.days} days</CardTitle>
        <CardDescription>From your own leads, bookings and website.</CardDescription>
        <CardAction><CardLink href={`${basePath}/analytics`}>Analytics</CardLink></CardAction>
      </CardHeader>
      <CardContent className="grid gap-6 [&>*]:min-w-0">
        {data.kpis && (
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {data.kpis.map((k) => {
              const c = kpiChange(k);
              return (
                <div key={k.key} className="grid content-start gap-1 rounded-lg border p-4">
                  <dt className="text-label text-muted-foreground">{k.label}</dt>
                  <dd className="text-title tabular-nums">{formatKpi(k)}</dd>
                  {c && <dd className={cn("text-caption tabular-nums", c.up === true ? "text-highlight-ink" : "text-muted-foreground")}>{c.text}</dd>}
                </div>
              );
            })}
          </dl>
        )}
        <div className="grid gap-2">
          <p className="text-label font-semibold">Website visits per day</p>
          {data.visits === 0 ? (
            <p className="text-label text-muted-foreground">No visits recorded yet. Visits are counted once your website is published.</p>
          ) : (
            <DayColumns data={data.visitsByDay} label="Visits" />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- pipeline and activity

export function PipelineCard({ data, basePath }: { data: PipelineSnapshot; basePath: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Open leads</CardTitle>
        <CardDescription>
          {data && data.open > 0
            ? `${data.open} open${data.openValueCents ? `, worth ${formatMoney(data.openValueCents, { whole: true })}` : ""}.`
            : "No open leads right now."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 [&>*]:min-w-0">
        {data && data.open > 0 && (
          <BarList empty="" rows={data.stages.map((s) => ({ key: s.id, label: s.name, value: s.count }))} />
        )}
        <CardLink href={`${basePath}/leads`}>Open the pipeline</CardLink>
      </CardContent>
    </Card>
  );
}

export function ActivityCard({ items, basePath, timeZone }: { items: RecentActivity[] } & Base) {
  const now = new Date();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>{items.length ? "The latest from your customers' timelines." : "Nothing yet. New leads, bookings and notes will show here."}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 [&>*]:min-w-0">
        {items.length > 0 && (
          <ol className="grid gap-3">
            {items.map((a) => (
              <li key={a.id} className="grid gap-0.5 [&>*]:min-w-0">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-label font-medium">
                    {a.contact ? <Link href={`${basePath}/contacts/${a.contact.id}`} className="hover:underline">{a.contact.name}</Link> : "Customer"}
                    <span className="font-normal text-muted-foreground"> · {activityTitle(a, timeZone, now)}</span>
                  </span>
                  <time dateTime={a.created_at} className="shrink-0 text-caption text-muted-foreground tabular-nums">{formatDateTime(a.created_at, timeZone, now)}</time>
                </span>
                {a.body && activityShowsBody(a.type) && <span className="line-clamp-1 text-caption text-muted-foreground">{a.body}</span>}
              </li>
            ))}
          </ol>
        )}
        <CardLink href={`${basePath}/contacts`}>All contacts</CardLink>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- getting set up

export function SetupCard({ steps, basePath }: { steps: SetupStep[]; basePath: string }) {
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Get set up</CardTitle>
        <CardDescription>{done} of {steps.length} done. These get customers booking and messaging you.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-2 md:grid-cols-2">
          {steps.map((s) => (
            <li key={s.key}>
              <Link
                href={`${basePath}/${s.segment}`}
                className={cn("flex items-start gap-3 rounded-lg border p-3 hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none", s.done && "opacity-70")}
              >
                {s.done
                  ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-highlight-ink" aria-label="Done" />
                  : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Not done" />}
                <span className="grid gap-0.5">
                  <span className={cn("text-label font-medium", s.done && "line-through")}>{s.label}</span>
                  <span className="text-caption text-muted-foreground">{s.detail}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
