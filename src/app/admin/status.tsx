import { StatusBadge } from "@/components/ui/status-badge";
import type { TenantStatus } from "@/server/auth/tenant";

export function TenantStatusBadge({ status }: { status: TenantStatus }) {
  const tone = status === "active" ? "success" : status === "suspended" ? "warning" : "neutral";
  const label = status === "active" ? "Active" : status === "suspended" ? "Suspended" : "Cancelled";
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

export function formatDateTime(iso: string, timeZone = "America/Boise") {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(iso));
}

export function describeAction(action: string) {
  const map: Record<string, string> = {
    "tenant.created": "Business created",
    "tenant.status_changed": "Status changed",
    "invitation.created": "Invitation sent",
    "invitation.revoked": "Invitation revoked",
    "invitation.accepted": "Invitation accepted",
    "member.role_changed": "Role changed",
    "member.removed": "Member removed",
    "impersonation.started": "Admin access started",
    "impersonation.ended": "Admin access ended",
  };
  return map[action] ?? action;
}
