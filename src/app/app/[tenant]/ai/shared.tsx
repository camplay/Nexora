import "server-only";
import Link from "next/link";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { describeParams, EDITABLE_FIELD, isRunnable } from "@/lib/ai-actions";
import { formatDateTime } from "@/lib/crm";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast, type MemberRole } from "@/server/auth/roles";
import type { ActionRow, ActionStatus, ActionTypeSetting } from "@/server/services/ai-actions";
import { DecideForm } from "./forms";

export const AI_PLANNED = ["suggested actions", "approvals", "AI activity", "usage and credits", "autonomy settings"];

/** Resolves the business for an AI page, or null for the demo workspace. */
export async function aiPageContext(slug: string) {
  const ws = await getWorkspaceContext(slug);
  return ws?.tenant ?? null;
}

export function DemoPlaceholder() {
  return <SectionPlaceholder segment="ai" plannedFeatures={AI_PLANNED} />;
}

export const STATUS_LABEL: Record<ActionStatus, { label: string; tone: StatusTone }> = {
  proposed: { label: "Waiting", tone: "warning" },
  approved: { label: "Approved", tone: "info" },
  executing: { label: "Running", tone: "info" },
  succeeded: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  rejected: { label: "Dismissed", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

const TRIGGERS: Record<string, string> = {
  site_form: "a website message",
  sms_inbound: "an incoming text",
  booking: "a booking",
  schedule: "a scheduled check",
  assistant: "an assistant chat",
  weekly_insights: "the weekly insights",
  automation: "an automation",
};

export function triggerText(a: Pick<ActionRow, "proposed_by" | "trigger_type">) {
  if (a.proposed_by === "user") return "Suggested by AI while you were working";
  return `Suggested by AI after ${TRIGGERS[a.trigger_type ?? ""] ?? "something happened"}`;
}

export function canApprove(role: MemberRole, type: ActionTypeSetting | undefined) {
  return !!type?.available && roleAtLeast(role, type.approver_role ?? "staff");
}

/** One AI action, with its details, and the approve/dismiss form when it is waiting. */
export function ActionCard({
  action, type, slug, timeZone, role, canWrite, approveLabel,
}: {
  action: ActionRow;
  type: ActionTypeSetting | undefined;
  slug: string;
  timeZone: string;
  role: MemberRole;
  canWrite: boolean;
  approveLabel?: string;
}) {
  const params = action.edited_params ?? action.params;
  const details = describeParams(action.action_type, params);
  const field = isRunnable(action.action_type) ? EDITABLE_FIELD[action.action_type] : undefined;
  const status = STATUS_LABEL[action.status];
  const waiting = action.status === "proposed";
  const editing = waiting && !!field && canWrite && canApprove(role, type);
  return (
    <article className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-overline text-muted-foreground">{type?.label ?? action.action_type}</p>
          <h3 className="text-body font-semibold">{action.summary}</h3>
        </div>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      </div>
      {action.contact && (
        <p className="text-label">
          Customer:{" "}
          <Link className="text-info-ink underline-offset-4 hover:underline" href={`/app/${slug}/contacts/${action.contact.id}`}>
            {action.contact.name}
          </Link>
        </p>
      )}
      {details.length > 0 && !editing && (
        <dl className="grid gap-1 text-label">
          {details.map((d) => (
            <div key={d.label} className="grid grid-cols-[6rem_1fr] gap-2">
              <dt className="text-muted-foreground">{d.label}</dt>
              <dd className="whitespace-pre-wrap break-words">{d.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-caption text-muted-foreground">
        {triggerText(action)} · {formatDateTime(action.created_at, timeZone)}
        {waiting && action.expires_at ? ` · expires ${formatDateTime(action.expires_at, timeZone)}` : ""}
        {action.status === "failed" && action.error ? ` · ${action.error}` : ""}
        {action.status === "rejected" && action.rejected_reason ? ` · ${action.rejected_reason}` : ""}
      </p>
      {waiting && canWrite && roleAtLeast(role, "staff") && (
        <DecideForm
          slug={slug}
          id={action.id}
          approveLabel={approveLabel ?? "Approve"}
          canApprove={canApprove(role, type)}
          edit={field ? { label: field.label, value: String(action.params[field.key] ?? ""), multiline: field.multiline, max: field.max } : undefined}
        />
      )}
    </article>
  );
}
