/**
 * Shape of the dashboard overview. Demo data (src/lib/demo) and, later, the
 * Supabase-backed service both return this type, so the UI never knows which
 * source it is rendering.
 */
export interface Metric {
  key: "totalLeads" | "newLeads" | "upcomingAppointments" | "websiteVisitors" | "conversionRate";
  label: string;
  value: string;
  /** Change vs. previous period, e.g. "+8.2%". */
  delta?: string;
  trend?: "up" | "down" | "flat";
  /** Whether "up" is good for this metric. */
  upIsGood?: boolean;
  context: string;
  /** Small series for the sparkline, oldest first. */
  spark?: number[];
}

export interface DailyPoint {
  date: string; // ISO date
  label: string; // "Nov 8"
  visitors: number;
  leads: number;
}

export interface PipelineStage {
  stage: string;
  count: number;
}

export type ActivityKind = "lead" | "booking" | "message" | "review" | "estimate" | "contact";

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  title: string;
  detail: string;
  time: string;
}

export type BookingStatus = "confirmed" | "pending" | "rescheduled" | "cancelled" | "completed";

export interface Booking {
  id: string;
  customer: string;
  initials: string;
  service: string;
  when: string;
  day: string;
  status: BookingStatus;
}

export interface MessagePreview {
  id: string;
  customer: string;
  initials: string;
  preview: string;
  time: string;
  unread: boolean;
  channel: "sms" | "email";
}

export interface DashboardOverview {
  metrics: Metric[];
  daily: DailyPoint[];
  pipeline: PipelineStage[];
  activity: ActivityItem[];
  bookings: Booking[];
  messages: MessagePreview[];
}
