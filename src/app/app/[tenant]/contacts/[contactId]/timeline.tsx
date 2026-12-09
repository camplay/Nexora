import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import { activityTitle } from "@/lib/activity";
import { formatDateTime } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { TIMELINE_FILTER_LABELS, TIMELINE_FILTERS, textTitle, timelineHref, type TimelineCursor, type TimelineFilter } from "@/lib/timeline";
import type { TimelineEntry } from "@/server/services/crm";
import { DeleteActivityButton } from "../crm-forms";

const dot =
  "relative grid gap-1 border-l py-3 pl-5 before:absolute before:top-4.5 before:-left-[5px] before:size-2.5 before:rounded-full before:border-2 before:border-card";

/** The contact's merged history: filter chips, entries newest first, and paging links. */
export function ContactTimeline({
  slug,
  contactId,
  entries,
  filter,
  before,
  next,
  tz,
  viewerId,
  canEdit,
  isAdmin,
}: {
  slug: string;
  contactId: string;
  entries: TimelineEntry[];
  filter: TimelineFilter;
  before: TimelineCursor | null;
  next: TimelineCursor | null;
  tz: string;
  viewerId: string;
  canEdit: boolean;
  isAdmin: boolean;
}) {
  const base = `/app/${slug}/contacts/${contactId}`;
  const now = new Date();
  return (
    <div className="grid gap-4">
      <nav aria-label="Show on timeline" className="flex flex-wrap gap-1.5">
        {TIMELINE_FILTERS.map((f) => (
          <Link
            key={f}
            href={timelineHref(base, f, null)}
            scroll={false}
            aria-current={f === filter ? "true" : undefined}
            className={cn(
              "rounded-full border px-2.5 py-1 text-caption font-medium transition-colors hover:bg-muted",
              f === filter && "border-transparent bg-primary text-primary-foreground hover:bg-primary/90",
            )}
          >
            {TIMELINE_FILTER_LABELS[f]}
          </Link>
        ))}
      </nav>

      {before && (
        <Link href={timelineHref(base, filter, null)} scroll={false} className="text-label font-medium text-primary underline-offset-4 hover:underline">
          Back to newest
        </Link>
      )}

      {entries.length === 0 ? (
        <p className="text-label text-muted-foreground">{filter === "all" && !before ? "Nothing here yet." : "Nothing to show here."}</p>
      ) : (
        <ol className="grid gap-0">
          {entries.map((e) => {
            if (e.source === "activity") {
              const a = e.activity;
              const own = a.actor_id === viewerId;
              const deletable = canEdit && ["note", "call", "email", "sms"].includes(a.type) && (own || isAdmin);
              const who = a.actor?.full_name || a.actor?.email;
              return (
                <li key={`a-${a.id}`} className={cn(dot, "before:bg-muted-foreground/60")}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {a.type === "ai" && <StatusBadge tone="active">AI</StatusBadge>}
                    <span className="text-label font-medium">{activityTitle(a, tz, now)}</span>
                    <span className="text-caption text-muted-foreground">
                      {formatDateTime(a.created_at, tz, now)}
                      {who && a.type !== "ai" && ` · ${who}`}
                    </span>
                    {deletable && <span className="ml-auto"><DeleteActivityButton slug={slug} contactId={contactId} activityId={a.id} /></span>}
                  </div>
                  {a.body && ["note", "call", "email", "sms", "form", "ai"].includes(a.type) && (
                    <p className="whitespace-pre-wrap break-words text-body">{a.body}</p>
                  )}
                </li>
              );
            }
            if (e.source === "text") {
              const t = e.text;
              return (
                <li key={`t-${e.id}`} className={cn(dot, t.direction === "inbound" ? "before:bg-highlight" : "before:bg-primary/70")}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link href={`/app/${slug}/conversations?c=${t.conversation_id}`} className="text-label font-medium hover:underline">
                      {textTitle(t)}
                    </Link>
                    <span className="text-caption text-muted-foreground">
                      {formatDateTime(e.at, tz, now)}
                      {t.sender && ` · ${t.sender}`}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-body">{t.body}</p>
                </li>
              );
            }
            return (
              <li key={`k-${e.event}-${e.id}`} className={cn(dot, "before:bg-muted-foreground/30")}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-label font-medium">{e.event === "done" ? "Follow-up done" : "Follow-up added"}</span>
                  <span className="text-caption text-muted-foreground">{formatDateTime(e.at, tz, now)}</span>
                </div>
                <p className="break-words text-body text-muted-foreground">{e.task.title}</p>
              </li>
            );
          })}
        </ol>
      )}

      {next && (
        <Link href={timelineHref(base, filter, next)} scroll={false} className="w-fit text-label font-medium text-primary underline-offset-4 hover:underline">
          Show older
        </Link>
      )}
    </div>
  );
}
