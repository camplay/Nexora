/** Notification kinds as people see them. Keys must match the notifications migration. */

export const NOTIFICATION_KINDS = ["lead", "text", "booking", "approval", "automation_failed"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_LABELS: Record<NotificationKind, { label: string; help: string; minRole: "staff" | "admin" }> = {
  lead: { label: "Website messages", help: "Someone sends the contact form on your website.", minRole: "staff" },
  text: { label: "Texts from customers", help: "A customer texts your business number.", minRole: "staff" },
  booking: { label: "Online bookings", help: "A customer books an appointment on your website.", minRole: "staff" },
  approval: { label: "AI approvals", help: "AI has prepared something that needs your OK.", minRole: "staff" },
  automation_failed: { label: "Automation problems", help: "An automation couldn't finish a step.", minRole: "admin" },
};

/** "5m", "3h", "2d": short age for lists. */
export function shortAge(iso: string, now = new Date()) {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}
