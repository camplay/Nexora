import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { roleAtLeast } from "@/server/auth/roles";
import type { TenantContext } from "@/server/auth/tenant";
import { createUserClient } from "@/server/db/server";
import {
  SIGNAL_RULES, failingAutomations, leadsDown, missedAppointments, pickSignals, uncontactedLeads, waitingTexts,
  type AppointmentRow, type ConversationRow, type FailureRow, type LeadRow, type Signal, type TouchRow,
} from "@/lib/signals";

/**
 * Gathers "Needs a look" signals from plain reads (no AI, no cost). The Command Center home
 * runs this as the signed-in person (RLS); the morning briefing runs it with the service role
 * for one business. Every query is scoped to the business and capped.
 */

const DAY = 86_400_000;
type Name = { name: string } | null;

function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

/** Today's date in the business's time zone, YYYY-MM-DD. */
export function localDay(timeZone: string, at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export async function gatherSignals(
  db: SupabaseClient,
  tenantId: string,
  opts: { staff: boolean; admin: boolean; timeZone: string; now?: number },
): Promise<Signal[]> {
  const now = opts.now ?? Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();

  const [leads, convs, appts, failures, thisWeek, lastWeek] = await Promise.all([
    db.from("leads").select("id, title, contact_id, created_at, contact:contacts(name), stage:pipeline_stages!inner(kind)")
      .eq("tenant_id", tenantId).eq("stage.kind", "open")
      .gte("created_at", iso(now - SIGNAL_RULES.uncontactedWithinMs)).lte("created_at", iso(now - SIGNAL_RULES.uncontactedAfterMs))
      .order("created_at", { ascending: false }).limit(100),
    opts.staff
      ? db.from("conversations").select("id, phone, last_message_at, unread_count, contact:contacts(name)")
          .eq("tenant_id", tenantId).gt("unread_count", 0).lte("last_message_at", iso(now - SIGNAL_RULES.textWaitingMs))
          .order("last_message_at").limit(20)
      : Promise.resolve({ data: [], error: null }),
    db.from("appointments").select("id, service_name, contact_id, ends_at, status, contact:contacts(name)")
      .eq("tenant_id", tenantId).in("status", ["scheduled", "no_show"])
      .gte("ends_at", iso(now - SIGNAL_RULES.missedWithinMs)).lte("ends_at", iso(now - SIGNAL_RULES.missedAfterMs))
      .order("ends_at", { ascending: false }).limit(50),
    opts.admin
      ? db.from("automation_runs").select("automation_id, last_error, created_at, automation:automations(name)")
          .eq("tenant_id", tenantId).eq("status", "failed").gte("created_at", iso(now - 7 * DAY))
          .order("created_at", { ascending: false }).limit(200)
      : Promise.resolve({ data: [], error: null }),
    db.from("leads").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).gte("created_at", iso(now - 7 * DAY)),
    db.from("leads").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId)
      .gte("created_at", iso(now - 14 * DAY)).lt("created_at", iso(now - 7 * DAY)),
  ]);
  fail(leads.error);
  fail(convs.error);
  fail(appts.error);
  fail(failures.error);

  const leadRows: LeadRow[] = (leads.data ?? []).map((l) => ({
    id: l.id as string, title: String(l.title), contact_id: l.contact_id as string, created_at: l.created_at as string,
    contact_name: (l.contact as unknown as Name)?.name ?? null,
  }));
  const apptRows: AppointmentRow[] = (appts.data ?? []).map((a) => ({
    id: a.id as string, service_name: String(a.service_name), contact_id: a.contact_id as string, ends_at: a.ends_at as string,
    status: String(a.status), contact_name: (a.contact as unknown as Name)?.name ?? null,
  }));

  // Anything that counts as reaching out, for those customers, since the oldest lead or appointment.
  const contactIds = [...new Set([...leadRows.map((l) => l.contact_id), ...apptRows.map((a) => a.contact_id)])];
  const touches: TouchRow[] = [];
  if (contactIds.length) {
    const since = iso(Math.min(...leadRows.map((l) => Date.parse(l.created_at)), ...apptRows.map((a) => Date.parse(a.ends_at)), now));
    const [acts, tasks, booked, threads] = await Promise.all([
      db.from("activities").select("contact_id, created_at").eq("tenant_id", tenantId).in("contact_id", contactIds)
        .in("type", ["note", "call", "email", "sms"]).gte("created_at", since).limit(1000),
      db.from("tasks").select("contact_id, created_at").eq("tenant_id", tenantId).in("contact_id", contactIds).gte("created_at", since).limit(500),
      db.from("appointments").select("contact_id, created_at").eq("tenant_id", tenantId).in("contact_id", contactIds).gte("created_at", since).limit(500),
      db.from("conversations").select("id, contact_id").eq("tenant_id", tenantId).in("contact_id", contactIds).limit(200),
    ]);
    for (const r of [...(acts.data ?? []), ...(tasks.data ?? []), ...(booked.data ?? [])]) {
      if (r.contact_id) touches.push({ contact_id: r.contact_id as string, at: r.created_at as string });
    }
    const byConv = new Map((threads.data ?? []).map((t) => [t.id as string, t.contact_id as string]));
    if (byConv.size) {
      const { data: sent } = await db.from("messages").select("conversation_id, created_at").eq("tenant_id", tenantId)
        .in("conversation_id", [...byConv.keys()]).eq("direction", "outbound").gte("created_at", since).limit(1000);
      for (const m of sent ?? []) touches.push({ contact_id: byConv.get(m.conversation_id as string)!, at: m.created_at as string });
    }
  }

  const convRows: ConversationRow[] = (convs.data ?? []).map((c) => ({
    id: c.id as string, phone: String(c.phone), last_message_at: c.last_message_at as string, unread_count: Number(c.unread_count),
    contact_name: (c.contact as unknown as Name)?.name ?? null,
  }));
  const grouped = new Map<string, FailureRow>();
  for (const f of failures.data ?? []) {
    const id = f.automation_id as string;
    const row = grouped.get(id) ?? { automation_id: id, name: (f.automation as unknown as Name)?.name ?? "An automation", failures: 0, last_error: (f.last_error as string | null) ?? null };
    row.failures += 1;
    grouped.set(id, row);
  }

  return [
    ...uncontactedLeads(leadRows, touches, now),
    ...waitingTexts(convRows, now),
    ...missedAppointments(apptRows, touches, now),
    ...failingAutomations([...grouped.values()]),
    ...(opts.staff ? leadsDown(thisWeek.count ?? 0, lastWeek.count ?? 0, localDay(opts.timeZone, new Date(now))) : []),
  ];
}

/** This person's "Needs a look" list: ranked, capped, without what they put off today. */
export async function listSignals(ctx: TenantContext) {
  const db = await createUserClient();
  const today = localDay(ctx.tenant.timezone);
  const [all, { data: off }] = await Promise.all([
    gatherSignals(db, ctx.tenant.id, { staff: roleAtLeast(ctx.role, "staff"), admin: roleAtLeast(ctx.role, "admin"), timeZone: ctx.tenant.timezone }),
    db.from("signal_dismissals").select("signal_key").eq("tenant_id", ctx.tenant.id).eq("user_id", ctx.profile.id).gte("until", today),
  ]);
  return pickSignals(all, new Set((off ?? []).map((d) => d.signal_key as string)));
}

/** "Not today": hides one signal for this person until tomorrow (the business's date). */
export async function dismissSignal(ctx: TenantContext, key: string) {
  const db = await createUserClient();
  const today = localDay(ctx.tenant.timezone);
  const { error } = await db.from("signal_dismissals").upsert(
    { tenant_id: ctx.tenant.id, user_id: ctx.profile.id, signal_key: key, until: today },
    { onConflict: "tenant_id,user_id,signal_key" },
  );
  fail(error);
  // Old entries are of no use; keep the table small.
  await db.from("signal_dismissals").delete().eq("tenant_id", ctx.tenant.id).eq("user_id", ctx.profile.id).lt("until", today);
}
