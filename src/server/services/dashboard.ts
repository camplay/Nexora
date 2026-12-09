import "server-only";
import { canApprove } from "@/lib/ai-actions";
import { todayRange } from "@/lib/business-metrics";
import { addDays, dayRange } from "@/lib/reports";
import { roleAtLeast } from "@/server/auth/roles";
import type { TenantContext } from "@/server/auth/tenant";
import { createUserClient } from "@/server/db/server";
import { getAutonomySettings, listOpenActions } from "@/server/services/ai-actions";
import { getMetricsPair } from "@/server/services/ai-insights";
import { getDefaultPipeline } from "@/server/services/crm";
import { getTraffic } from "@/server/services/reports";
import { fillDays, summarizePipeline, type Kpi, type PipelineSnapshot } from "@/lib/dashboard";

export type { Kpi, PipelineSnapshot };

/**
 * The Overview (business home) from live records only. Every read runs as the signed-in user,
 * so RLS limits it to what that person may see, and each part is its own function so the page
 * can stream parts independently. Indexes used: appointments_tenant_starts_idx,
 * conversations_tenant_recent_idx, tasks_open_idx, ai_actions_tenant_status_idx,
 * activities_tenant_idx, leads_tenant_idx.
 */

type Contact = { id: string; name: string } | null;

export type TodayAppointment = { id: string; service_name: string; starts_at: string; status: string; contact: Contact };
export type UnreadConversation = { id: string; phone: string; last_message_at: string; last_message_preview: string | null; unread_count: number; contact: Contact };
export type OverdueTask = { id: string; title: string; due_at: string; contact: Contact };

export type Attention = {
  appointmentsToday: { count: number; items: TodayAppointment[] };
  unread: { count: number; items: UnreadConversation[] };
  overdue: { count: number; items: OverdueTask[] };
  /** Null when the person can't see the AI queue (viewers). */
  approvals: number | null;
};

const LIST = 5;

function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export async function getAttention(ctx: TenantContext): Promise<Attention> {
  const supabase = await createUserClient();
  const t = ctx.tenant.id;
  const { start, end } = todayRange(ctx.tenant.timezone);
  const now = new Date().toISOString();
  const staff = roleAtLeast(ctx.role, "staff");

  const [appts, unread, overdue, approvals] = await Promise.all([
    supabase.from("appointments").select("id, service_name, starts_at, status, contact:contacts(id, name)", { count: "exact" })
      .eq("tenant_id", t).gte("starts_at", start).lt("starts_at", end).neq("status", "cancelled").order("starts_at").limit(8),
    supabase.from("conversations").select("id, phone, last_message_at, last_message_preview, unread_count, contact:contacts(id, name)", { count: "exact" })
      .eq("tenant_id", t).gt("unread_count", 0).order("last_message_at", { ascending: false }).limit(LIST),
    supabase.from("tasks").select("id, title, due_at, contact:contacts(id, name)", { count: "exact" })
      .eq("tenant_id", t).is("done_at", null).lt("due_at", now).order("due_at").limit(LIST),
    staff ? approvalsWaiting(ctx) : Promise.resolve(null),
  ]);
  fail(appts.error);
  fail(unread.error);
  fail(overdue.error);
  return {
    appointmentsToday: { count: appts.count ?? 0, items: (appts.data ?? []) as unknown as TodayAppointment[] },
    unread: { count: unread.count ?? 0, items: (unread.data ?? []) as unknown as UnreadConversation[] },
    overdue: { count: overdue.count ?? 0, items: (overdue.data ?? []) as unknown as OverdueTask[] },
    approvals,
  };
}

/** AI actions this person could approve now (same rule as the AI approvals tab). */
export async function approvalsWaiting(ctx: TenantContext) {
  const [settings, open] = await Promise.all([getAutonomySettings(ctx.tenant.id), listOpenActions(ctx.tenant.id)]);
  const types = new Map(settings.types.map((x) => [x.key, x]));
  return open.filter((a) => a.mode !== "advisory" && canApprove(ctx.role, types.get(a.action_type))).length;
}

// ---------------------------------------------------------------- performance


export type Performance = {
  days: number;
  /** Owners and admins only; null for staff and viewers. */
  kpis: Kpi[] | null;
  visitsByDay: { day: string; value: number }[];
  visits: number;
  previousVisits: number;
};

const PERIOD = 30;

export async function getPerformance(ctx: TenantContext): Promise<Performance> {
  const admin = roleAtLeast(ctx.role, "admin");
  const tz = ctx.tenant.timezone;
  const cur = dayRange(PERIOD, tz);
  const prev = { from: addDays(cur.from, -PERIOD), to: addDays(cur.from, -1) };
  const [traffic, prevTraffic, pair] = await Promise.all([
    getTraffic(ctx.tenant.id, cur.from, cur.to),
    getTraffic(ctx.tenant.id, prev.from, prev.to),
    admin ? getMetricsPair(ctx.tenant.id, PERIOD) : Promise.resolve(null),
  ]);
  const visitsByDay = fillDays(cur.from, PERIOD, traffic.by_day.map((d) => ({ day: d.day, value: d.views })));
  const kpis: Kpi[] | null = pair
    ? [
        { key: "new_leads", label: "New leads", value: pair.current.leads.new, previous: pair.previous.leads.new, format: "count" },
        { key: "booked", label: "Appointments booked", value: pair.current.appointments.booked, previous: pair.previous.appointments.booked, format: "count" },
        { key: "won_value", label: "Value won", value: pair.current.leads.won_value_cents, previous: pair.previous.leads.won_value_cents, format: "money" },
        { key: "visits", label: "Website visits", value: traffic.views, previous: prevTraffic.views, format: "count" },
      ]
    : null;
  return { days: PERIOD, kpis, visitsByDay, visits: traffic.views, previousVisits: prevTraffic.views };
}


// ---------------------------------------------------------------- pipeline


/** Open leads per stage of the main pipeline. */
export async function getPipelineSnapshot(tenantId: string): Promise<PipelineSnapshot> {
  const main = await getDefaultPipeline(tenantId);
  if (!main) return null;
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("leads").select("stage_id, value_cents")
    .eq("tenant_id", tenantId).eq("pipeline_id", main.pipeline.id).is("closed_at", null).limit(5000);
  fail(error);
  return summarizePipeline(main.stages, data ?? []);
}


// ---------------------------------------------------------------- recent activity

export type RecentActivity = {
  id: string;
  type: string;
  body: string | null;
  meta: Record<string, unknown>;
  created_at: string;
  contact: Contact;
  actor: { full_name: string | null; email: string } | null;
};

export async function getRecentActivity(tenantId: string, limit = 8): Promise<RecentActivity[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("activities")
    .select("id, type, body, meta, created_at, contact:contacts(id, name), actor:profiles(full_name, email)")
    .eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(limit);
  fail(error);
  return (data ?? []) as unknown as RecentActivity[];
}

// ---------------------------------------------------------------- getting set up

export type SetupStep = { key: "site" | "services" | "hours" | "contact"; label: string; detail: string; done: boolean; segment: string };

/** First-week checklist. Each step is a real record check; the card hides once all are done. */
export async function getSetupSteps(tenantId: string): Promise<SetupStep[]> {
  const supabase = await createUserClient();
  const head = { count: "exact" as const, head: true };
  const [site, services, hours, contacts] = await Promise.all([
    supabase.from("sites").select("id", head).eq("tenant_id", tenantId).eq("status", "live"),
    supabase.from("services").select("id", head).eq("tenant_id", tenantId),
    supabase.from("availability_rules").select("id", head).eq("tenant_id", tenantId),
    supabase.from("contacts").select("id", head).eq("tenant_id", tenantId),
  ]);
  return [
    { key: "site", label: "Publish your website", detail: "Customers find you and send requests from it.", done: (site.count ?? 0) > 0, segment: "websites" },
    { key: "services", label: "Add the services you offer", detail: "They appear on your booking page.", done: (services.count ?? 0) > 0, segment: "appointments/services" },
    { key: "hours", label: "Set your working hours", detail: "Customers can only book inside them.", done: (hours.count ?? 0) > 0, segment: "appointments/availability" },
    { key: "contact", label: "Add your first customer", detail: "Or wait for one to come in from your website.", done: (contacts.count ?? 0) > 0, segment: "contacts/new" },
  ];
}
