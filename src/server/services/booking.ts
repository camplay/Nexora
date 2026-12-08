import "server-only";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";
import { DEFAULT_BOOKING_SETTINGS, type AppointmentStatus, type BookingSettings, type ServiceInput } from "@/lib/booking";

/**
 * Booking data for the dashboard. Every query runs as the signed-in user, so RLS limits it to
 * the caller's own business; callers also pass the tenant id resolved from the URL and every
 * lookup by id is filtered by it too.
 */

export type ServiceRow = {
  id: string;
  name: string;
  description: string | null;
  duration_min: number;
  buffer_before_min: number;
  buffer_after_min: number;
  price_cents: number | null;
  is_bookable: boolean;
  position: number;
};
export type HoursRow = { id: string; weekday: number; start_time: string; end_time: string };
export type BlockedRow = { id: string; starts_on: string; ends_on: string; reason: string | null };
export type AppointmentRow = {
  id: string;
  contact_id: string;
  lead_id: string | null;
  service_id: string | null;
  service_name: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  source: "manual" | "website";
  address: string | null;
  notes: string | null;
  customer_notes: string | null;
  sms_opt_in: boolean;
  assigned_to: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  contact: { id: string; name: string; phone: string | null; email: string | null; address: string | null } | null;
};

const SERVICE_COLUMNS = "id, name, description, duration_min, buffer_before_min, buffer_after_min, price_cents, is_bookable, position";
const APPOINTMENT_COLUMNS =
  "id, contact_id, lead_id, service_id, service_name, starts_at, ends_at, status, source, address, notes, customer_notes, sms_opt_in, assigned_to, cancelled_at, cancel_reason, created_at, contact:contacts(id, name, phone, email, address)";

export function bookingError(message: string) {
  if (message.includes("appointments_no_overlap")) return "That time overlaps another appointment (including travel or setup time). Pick another time.";
  if (message.includes("service not found")) return "That service wasn't found.";
  if (message.includes("assignee is not a member")) return "That person isn't on your team.";
  if (message.includes("appointments_check")) return "The end time must be after the start, and within 24 hours.";
  if (message.includes("availability_rules_check")) return "The end must be after the start.";
  return friendlyDbError(message);
}

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(bookingError(error.message));
}

// ---------------------------------------------------------------- services

export async function listServices(tenantId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("services").select(SERVICE_COLUMNS).eq("tenant_id", tenantId).order("position").order("name");
  fail(error);
  return (data ?? []) as ServiceRow[];
}

export async function createService(tenantId: string, input: ServiceInput) {
  const supabase = await createUserClient();
  const { data: last } = await supabase.from("services").select("position").eq("tenant_id", tenantId).order("position", { ascending: false }).limit(1);
  const position = (last?.[0]?.position ?? 0) + 1;
  const { error } = await supabase.from("services").insert({ tenant_id: tenantId, ...input, position });
  fail(error);
}

export async function updateService(tenantId: string, id: string, input: ServiceInput) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("services").update(input).eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That service wasn't found, or you can't edit it.");
}

export async function deleteService(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("services").delete().eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That service wasn't found, or you can't delete it.");
}

/** Swaps a service with its neighbour above or below. */
export async function moveService(tenantId: string, id: string, direction: "up" | "down") {
  const services = await listServices(tenantId);
  const i = services.findIndex((s) => s.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= services.length) return;
  const supabase = await createUserClient();
  // Renumber everything so equal positions can't get stuck.
  const order = services.map((s) => s.id);
  [order[i], order[j]] = [order[j], order[i]];
  for (const [k, sid] of order.entries()) {
    const { error } = await supabase.from("services").update({ position: k + 1 }).eq("tenant_id", tenantId).eq("id", sid);
    fail(error);
  }
}

// ---------------------------------------------------------------- hours, blocked dates, settings

export async function listHours(tenantId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("availability_rules")
    .select("id, weekday, start_time, end_time")
    .eq("tenant_id", tenantId)
    .order("weekday")
    .order("start_time");
  fail(error);
  return (data ?? []) as HoursRow[];
}

export async function addHours(tenantId: string, weekday: number, start: string, end: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("availability_rules").insert({ tenant_id: tenantId, weekday, start_time: start, end_time: end });
  fail(error);
}

export async function deleteHours(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("availability_rules").delete().eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("Those hours weren't found, or you can't change them.");
}

/** Replaces a whole week of hours in one go (used by "same hours every weekday"). */
export async function replaceHours(tenantId: string, windows: { weekday: number; start: string; end: string }[]) {
  const supabase = await createUserClient();
  const { error: dErr } = await supabase.from("availability_rules").delete().eq("tenant_id", tenantId);
  fail(dErr);
  if (!windows.length) return;
  const { error } = await supabase
    .from("availability_rules")
    .insert(windows.map((w) => ({ tenant_id: tenantId, weekday: w.weekday, start_time: w.start, end_time: w.end })));
  fail(error);
}

export async function listBlocked(tenantId: string, fromDate: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("availability_exceptions")
    .select("id, starts_on, ends_on, reason")
    .eq("tenant_id", tenantId)
    .gte("ends_on", fromDate)
    .order("starts_on");
  fail(error);
  return (data ?? []) as BlockedRow[];
}

export async function addBlocked(tenantId: string, v: { starts_on: string; ends_on: string; reason: string | null }) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("availability_exceptions").insert({ tenant_id: tenantId, ...v });
  fail(error);
}

export async function deleteBlocked(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("availability_exceptions").delete().eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That blocked date wasn't found, or you can't change it.");
}

export async function getSettings(tenantId: string): Promise<BookingSettings> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("booking_settings")
    .select("slot_interval_min, min_notice_min, max_days_ahead, cancel_notice_min")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  fail(error);
  return (data as BookingSettings | null) ?? DEFAULT_BOOKING_SETTINGS;
}

export async function saveSettings(tenantId: string, s: BookingSettings) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("booking_settings").upsert({ tenant_id: tenantId, ...s }, { onConflict: "tenant_id" });
  fail(error);
}

// ---------------------------------------------------------------- appointments

export async function listAppointments(tenantId: string, fromIso: string, toIso: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("appointments")
    .select(APPOINTMENT_COLUMNS)
    .eq("tenant_id", tenantId)
    .gte("starts_at", fromIso)
    .lt("starts_at", toIso)
    .order("starts_at")
    .limit(1000);
  fail(error);
  return (data ?? []) as unknown as AppointmentRow[];
}

export async function listContactAppointments(tenantId: string, contactId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("appointments")
    .select(APPOINTMENT_COLUMNS)
    .eq("tenant_id", tenantId)
    .eq("contact_id", contactId)
    .order("starts_at", { ascending: false })
    .limit(100);
  fail(error);
  return (data ?? []) as unknown as AppointmentRow[];
}

export async function getAppointment(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("appointments").select(APPOINTMENT_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  fail(error);
  return data as unknown as AppointmentRow | null;
}

export type AppointmentWrite = {
  contact_id: string;
  service_id: string | null;
  service_name: string | null;
  starts_at: string;
  ends_at: string | null;
  address: string | null;
  notes: string | null;
  assigned_to: string | null;
};

export async function createAppointment(tenantId: string, input: AppointmentWrite) {
  const supabase = await createUserClient();
  // Link the customer's most recent open lead, so the job and the booking stay together.
  const { data: leads } = await supabase
    .from("leads")
    .select("id, closed_at")
    .eq("tenant_id", tenantId)
    .eq("contact_id", input.contact_id)
    .is("closed_at", null)
    .order("created_at", { ascending: false })
    .limit(1);
  const { data, error } = await supabase
    .from("appointments")
    .insert({ tenant_id: tenantId, ...input, service_name: input.service_name ?? "", lead_id: leads?.[0]?.id ?? null })
    .select("id")
    .single();
  fail(error);
  return data.id as string;
}

export async function updateAppointment(tenantId: string, id: string, input: Omit<AppointmentWrite, "contact_id">) {
  const supabase = await createUserClient();
  const patch: Record<string, unknown> = { ...input };
  if (!input.service_name) delete patch.service_name;
  const { data, error } = await supabase.from("appointments").update(patch).eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That appointment wasn't found, or you can't edit it.");
}

export async function setAppointmentStatus(tenantId: string, id: string, status: AppointmentStatus, reason: string | null) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("appointments")
    .update({ status, cancel_reason: status === "cancelled" ? reason : null })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select("id");
  fail(error);
  if (!data?.length) throw new Error("That appointment wasn't found, or you can't change it.");
}

export async function deleteAppointment(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("appointments").delete().eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That appointment wasn't found, or you can't delete it.");
}

/** Open times for a service, for the dashboard's booking form. */
export async function openTimes(tenantId: string, serviceId: string, fromDate: string, days: number) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("booking_slots", { p_tenant: tenantId, p_service: serviceId, p_from: fromDate, p_days: days });
  fail(error);
  return (data ?? []) as string[];
}
