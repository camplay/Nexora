"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { requireTenantRole, type TenantContext } from "@/server/auth/tenant";
import { errorMessage, fieldErrors } from "@/server/actions";
import { recordAuditEvent } from "@/server/services/tenants";
import * as booking from "@/server/services/booking";
import {
  APPOINTMENT_STATUSES,
  appointmentSchema,
  blockedDatesSchema,
  bookingSettingsSchema,
  hoursWindowSchema,
  serviceSchema,
  WEEKDAYS,
  zonedToIso,
  type AppointmentStatus,
} from "@/lib/booking";

// The tenant always comes from the URL slug, checked against the caller's membership. Ids
// from the form are only used together with that tenant, and RLS checks them again.

const str = (form: FormData, key: string) => String(form.get(key) ?? "");
const id = (form: FormData, key: string) => {
  const r = z.uuid().safeParse(form.get(key));
  return r.success ? r.data : null;
};

async function audit(ctx: TenantContext, action: string, targetType: string, targetId: string) {
  if (!ctx.impersonationId) return;
  await recordAuditEvent({ tenantId: ctx.tenant.id, action, targetType, targetId, impersonationId: ctx.impersonationId });
}

function oops(e: unknown): ActionState {
  unstable_rethrow(e);
  return { error: errorMessage(e) };
}

const base = (ctx: TenantContext) => `/app/${ctx.tenant.slug}/appointments`;

function refresh(ctx: TenantContext, contactId?: string | null) {
  revalidatePath(base(ctx), "layout");
  if (contactId) revalidatePath(`/app/${ctx.tenant.slug}/contacts/${contactId}`);
}

// ---------------------------------------------------------------- services

function serviceFromForm(form: FormData) {
  const r = serviceSchema.safeParse({
    name: str(form, "name"),
    description: str(form, "description"),
    duration_min: str(form, "duration_min"),
    buffer_before_min: str(form, "buffer_before_min") || "0",
    buffer_after_min: str(form, "buffer_after_min") || "0",
    price: str(form, "price"),
    is_bookable: form.get("is_bookable") === "on",
  });
  if (!r.success) return r;
  const { price, ...rest } = r.data;
  return { success: true as const, data: { ...rest, price_cents: price } };
}

export async function createServiceAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const s = serviceFromForm(form);
    if (!s.success) return fieldErrors(s.error);
    await booking.createService(ctx.tenant.id, s.data);
    refresh(ctx);
    return { ok: true, message: `${s.data.name} added.` };
  } catch (e) {
    return oops(e);
  }
}

export async function updateServiceAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const serviceId = id(form, "serviceId");
    if (!serviceId) return { error: "That service wasn't found." };
    const s = serviceFromForm(form);
    if (!s.success) return fieldErrors(s.error);
    await booking.updateService(ctx.tenant.id, serviceId, s.data);
    refresh(ctx);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteServiceAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const serviceId = id(form, "serviceId");
    if (!serviceId) return { error: "That service wasn't found." };
    await booking.deleteService(ctx.tenant.id, serviceId);
    refresh(ctx);
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

export async function moveServiceAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const serviceId = id(form, "serviceId");
    const dir = str(form, "direction");
    if (!serviceId || (dir !== "up" && dir !== "down")) return { error: "That service wasn't found." };
    await booking.moveService(ctx.tenant.id, serviceId, dir);
    refresh(ctx);
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

// ---------------------------------------------------------------- hours, blocked dates, settings

export async function addHoursAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const w = hoursWindowSchema.safeParse({ weekday: str(form, "weekday"), start: str(form, "start"), end: str(form, "end") });
    if (!w.success) return fieldErrors(w.error);
    await booking.addHours(ctx.tenant.id, w.data.weekday, w.data.start, w.data.end);
    refresh(ctx);
    return { ok: true, message: "Hours added." };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteHoursAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const hoursId = id(form, "hoursId");
    if (!hoursId) return { error: "Those hours weren't found." };
    await booking.deleteHours(ctx.tenant.id, hoursId);
    refresh(ctx);
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

/** Sets the same hours on every ticked day and clears the others. */
export async function setWeekHoursAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const days = WEEKDAYS.filter((d) => form.get(`day${d.n}`) === "on").map((d) => d.n);
    const windows = [];
    for (const weekday of days) {
      const w = hoursWindowSchema.safeParse({ weekday, start: str(form, "start"), end: str(form, "end") });
      if (!w.success) return fieldErrors(w.error);
      windows.push(w.data);
    }
    await booking.replaceHours(ctx.tenant.id, windows);
    refresh(ctx);
    return { ok: true, message: days.length ? "Booking hours saved." : "Booking hours cleared. Customers can't book online until you add some." };
  } catch (e) {
    return oops(e);
  }
}

export async function addBlockedAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const b = blockedDatesSchema.safeParse({ starts_on: str(form, "starts_on"), ends_on: str(form, "ends_on"), reason: str(form, "reason") });
    if (!b.success) return fieldErrors(b.error);
    await booking.addBlocked(ctx.tenant.id, b.data);
    refresh(ctx);
    return { ok: true, message: "Dates blocked." };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteBlockedAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const blockedId = id(form, "blockedId");
    if (!blockedId) return { error: "That blocked date wasn't found." };
    await booking.deleteBlocked(ctx.tenant.id, blockedId);
    refresh(ctx);
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

export async function saveSettingsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const hoursToMin = (k: string) => {
      const v = str(form, k).trim();
      return v === "" ? "" : String(Math.round(Number(v) * 60));
    };
    const s = bookingSettingsSchema.safeParse({
      slot_interval_min: str(form, "slot_interval_min"),
      min_notice_min: hoursToMin("min_notice_hours"),
      max_days_ahead: str(form, "max_days_ahead"),
      cancel_notice_min: hoursToMin("cancel_notice_hours"),
    });
    if (!s.success) {
      const r = fieldErrors(s.error);
      // The form asks in hours; point errors at those fields.
      const fe = r.fieldErrors ?? {};
      if (fe.min_notice_min) fe.min_notice_hours = "Enter between 0 and 336 hours.";
      if (fe.cancel_notice_min) fe.cancel_notice_hours = "Enter between 0 and 336 hours.";
      return { ...r, fieldErrors: fe };
    }
    await booking.saveSettings(ctx.tenant.id, s.data);
    refresh(ctx);
    return { ok: true, message: "Booking rules saved." };
  } catch (e) {
    return oops(e);
  }
}

// ---------------------------------------------------------------- appointments

function appointmentFromForm(form: FormData) {
  return appointmentSchema.safeParse({
    contactId: str(form, "contactId"),
    serviceId: str(form, "serviceId"),
    serviceName: str(form, "serviceName"),
    date: str(form, "date"),
    time: str(form, "time"),
    duration: str(form, "duration"),
    address: str(form, "address"),
    notes: str(form, "notes"),
    assignedTo: str(form, "assignedTo"),
  });
}

async function toWrite(ctx: TenantContext, v: z.output<typeof appointmentSchema>) {
  const startsAt = zonedToIso(v.date, v.time, ctx.tenant.timezone);
  if (!startsAt) throw new Error("Pick a date and time.");
  let minutes = v.duration ? Number(v.duration) : null;
  if (minutes == null && v.serviceId) {
    const svc = (await booking.listServices(ctx.tenant.id)).find((s) => s.id === v.serviceId);
    minutes = svc?.duration_min ?? null;
  }
  return {
    contact_id: v.contactId,
    service_id: v.serviceId || null,
    service_name: v.serviceName,
    starts_at: startsAt,
    ends_at: new Date(new Date(startsAt).getTime() + (minutes ?? 60) * 60_000).toISOString(),
    address: v.address,
    notes: v.notes,
    assigned_to: v.assignedTo || null,
  };
}

export async function createAppointmentAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const v = appointmentFromForm(form);
    if (!v.success) return fieldErrors(v.error);
    const write = await toWrite(ctx, v.data);
    const apptId = await booking.createAppointment(ctx.tenant.id, write);
    await audit(ctx, "appointment.created", "appointment", apptId);
    refresh(ctx, write.contact_id);
    target = `${base(ctx)}/${apptId}`;
  } catch (e) {
    return oops(e);
  }
  redirect(target);
}

export async function updateAppointmentAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const apptId = id(form, "appointmentId");
    if (!apptId) return { error: "That appointment wasn't found." };
    const v = appointmentFromForm(form);
    if (!v.success) return fieldErrors(v.error);
    const { contact_id, ...write } = await toWrite(ctx, v.data);
    await booking.updateAppointment(ctx.tenant.id, apptId, write);
    await audit(ctx, "appointment.updated", "appointment", apptId);
    refresh(ctx, contact_id);
    return { ok: true, message: "Appointment saved." };
  } catch (e) {
    return oops(e);
  }
}

export async function setStatusAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "staff", { write: true });
    const apptId = id(form, "appointmentId");
    const status = str(form, "status") as AppointmentStatus;
    if (!apptId || !APPOINTMENT_STATUSES.includes(status)) return { error: "That appointment wasn't found." };
    const reason = str(form, "reason").trim().slice(0, 500) || null;
    await booking.setAppointmentStatus(ctx.tenant.id, apptId, status, reason);
    await audit(ctx, `appointment.${status}`, "appointment", apptId);
    refresh(ctx, id(form, "contactId"));
    return { ok: true };
  } catch (e) {
    return oops(e);
  }
}

export async function deleteAppointmentAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const apptId = id(form, "appointmentId");
    if (!apptId) return { error: "That appointment wasn't found." };
    await booking.deleteAppointment(ctx.tenant.id, apptId);
    await audit(ctx, "appointment.deleted", "appointment", apptId);
    refresh(ctx, id(form, "contactId"));
    target = base(ctx);
  } catch (e) {
    return oops(e);
  }
  redirect(target);
}

/** Open times for the dashboard booking form. */
export async function openTimesAction(slug: string, serviceId: string, date: string): Promise<{ times: string[] } | { error: string }> {
  try {
    const ctx = await requireTenantRole(slug, "viewer");
    if (!z.uuid().safeParse(serviceId).success || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { times: [] };
    return { times: await booking.openTimes(ctx.tenant.id, serviceId, date, 1) };
  } catch (e) {
    unstable_rethrow(e);
    return { error: errorMessage(e) };
  }
}
