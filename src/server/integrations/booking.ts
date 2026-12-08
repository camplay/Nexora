import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { serverEnv } from "@/env";
import { createServiceRoleClient } from "@/server/db/admin";
import { formatLongDay, formatTimeInZone, type BookingOptions, type SiteBookingData } from "@/lib/booking";
import { formatPhone } from "@/lib/crm";

/**
 * Website booking, server side. The routes under /api/booking have already validated the
 * fields and spam checks; these call the booking functions in the database with the
 * service-role key (the only caller they accept). The database checks again that the site
 * is live, the service bookable, and the time really free.
 */

export class BookingRejected extends Error {
  constructor(message: string, readonly status = 400, readonly slotTaken = false) {
    super(message);
  }
}

export type BookResult = {
  appointment_id: string;
  tenant_id: string;
  tenant_slug: string;
  business_name: string;
  site_name: string;
  site_slug: string;
  primary_domain: string | null;
  timezone: string;
  service_name: string;
  starts_at: string;
  ends_at: string;
  contact_id: string;
  lead_id: string | null;
  new_contact: boolean;
  customer_phone: string;
  sms_opt_in: boolean;
  business_phone: string | null;
  notify: string[];
};

export type ManagedAppointment = {
  appointment_id: string;
  site_id: string | null;
  service_id: string | null;
  service_name: string;
  starts_at: string;
  ends_at: string;
  status: "scheduled" | "completed" | "cancelled" | "no_show";
  timezone: string;
  business_name: string;
  business_phone: string | null;
  customer_name: string | null;
  cancel_notice_min: number;
  can_change: boolean;
  can_reschedule: boolean;
};

/** A new secret for the customer's change/cancel link, and the hash the database keeps. */
export function newManageToken() {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: hashManageToken(token) };
}

export function hashManageToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * The customer's change/cancel link, built only from what the database says about the site
 * (never from request headers), so a texted link always points at the real website.
 */
export function manageUrl(r: Pick<BookResult, "site_slug" | "primary_domain">, token: string, platformUrl: string) {
  const base = r.primary_domain ? `https://${r.primary_domain}` : `${platformUrl.replace(/\/$/, "")}/sites/${r.site_slug}`;
  return `${base}/appointment/${token}`;
}

/** Link secrets are 32 url-safe characters; anything else is not worth a database call. */
export const isManageToken = (t: string) => /^[A-Za-z0-9_-]{32}$/.test(t);

function rejectFrom(message: string): never {
  if (message.includes("not accepting")) throw new BookingRejected("Online booking isn't available right now. Please call us instead.", 404);
  if (message.includes("not bookable")) throw new BookingRejected("That service can't be booked online. Please call us.", 400);
  if (message.includes("slot taken")) throw new BookingRejected("Sorry, that time was just taken. Please pick another.", 409, true);
  if (message.includes("too many")) throw new BookingRejected("We've received several bookings from you already. Please call us if you need more.", 429);
  if (message.includes("too late")) throw new BookingRejected("It's too close to the appointment to change it online. Please call us.", 409);
  if (message.includes("not found")) throw new BookingRejected("We couldn't find that appointment.", 404);
  if (/required|invalid/.test(message)) throw new BookingRejected("Please check the form and try again.");
  throw new Error(message);
}

export async function bookingOptions(siteId: string): Promise<BookingOptions> {
  const { data, error } = await createServiceRoleClient().rpc("site_booking_options", { p_site: siteId });
  if (error) rejectFrom(error.message);
  return data as BookingOptions;
}

export async function bookingSlots(siteId: string, serviceId: string, from: string, days: number): Promise<string[]> {
  const { data, error } = await createServiceRoleClient().rpc("site_booking_slots", { p_site: siteId, p_service: serviceId, p_from: from, p_days: days });
  if (error) rejectFrom(error.message);
  return (data ?? []) as string[];
}

export async function book(data: SiteBookingData, tokenHash: string, ipHash: string | null): Promise<BookResult> {
  const { data: result, error } = await createServiceRoleClient().rpc("site_book", {
    p_site: data.siteId,
    p_service: data.serviceId,
    p_starts_at: data.startsAt,
    p_name: data.name,
    p_email: data.email,
    p_phone: data.phone,
    p_address: data.address,
    p_notes: data.notes,
    p_sms_opt_in: data.smsOptIn,
    p_token_hash: tokenHash,
    p_ip_hash: ipHash,
  });
  if (error) rejectFrom(error.message);
  return result as BookResult;
}

export async function getManaged(token: string): Promise<ManagedAppointment | null> {
  if (!isManageToken(token)) return null;
  const { data, error } = await createServiceRoleClient().rpc("booking_manage_get", { p_token_hash: hashManageToken(token) });
  if (error) {
    if (error.message.includes("not found")) return null;
    throw new Error(error.message);
  }
  return data as ManagedAppointment;
}

export async function managedSlots(token: string, from: string, days: number): Promise<string[]> {
  const { data, error } = await createServiceRoleClient().rpc("booking_manage_slots", { p_token_hash: hashManageToken(token), p_from: from, p_days: days });
  if (error) rejectFrom(error.message);
  return (data ?? []) as string[];
}

export async function cancelManaged(token: string, reason: string | null) {
  const { data, error } = await createServiceRoleClient().rpc("booking_manage_cancel", { p_token_hash: hashManageToken(token), p_reason: reason });
  if (error) rejectFrom(error.message);
  return data as { appointment_id: string; tenant_id: string; status: string };
}

export async function rescheduleManaged(token: string, startsAt: string) {
  const { data, error } = await createServiceRoleClient().rpc("booking_manage_reschedule", { p_token_hash: hashManageToken(token), p_starts_at: startsAt });
  if (error) rejectFrom(error.message);
  return data as { appointment_id: string; tenant_id: string; starts_at: string; ends_at: string };
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Emails the owners about a new website booking through Resend. Does nothing (and never
 * throws) until RESEND_API_KEY and EMAIL_FROM are set.
 */
export async function emailOwnersNewBooking(r: BookResult, data: SiteBookingData, appUrl: string): Promise<boolean> {
  const env = serverEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || r.notify.length === 0) return false;
  const when = `${formatLongDay(r.starts_at, r.timezone)} at ${formatTimeInZone(r.starts_at, r.timezone)}`;
  const link = `${appUrl.replace(/\/$/, "")}/app/${r.tenant_slug}/appointments/${r.appointment_id}`;
  const rows: [string, string | null][] = [
    ["Service", r.service_name],
    ["When", when],
    ["Name", data.name],
    ["Phone", formatPhone(data.phone)],
    ["Email", data.email],
    ["Address", data.address],
    ["Notes", data.notes],
  ];
  const subject = `New booking: ${r.service_name}, ${when}`;
  const text = [`${data.name} booked online on ${r.site_name || r.business_name}.`, "", ...rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), "", link].join("\n");
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#0B1220">
<p><strong>${escapeHtml(data.name)}</strong> booked online on ${escapeHtml(r.site_name || r.business_name)}.</p>
<table style="border-collapse:collapse">${rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#64748b;vertical-align:top">${k}</td><td style="padding:2px 0;white-space:pre-wrap">${escapeHtml(v!)}</td></tr>`)
    .join("")}</table>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#0B1220;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open in Nexora</a></p>
</div>`;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: r.notify.slice(0, 50), subject, text, html, ...(data.email ? { reply_to: data.email } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("booking: owner email failed", res.status, await res.text().catch(() => ""));
    return res.ok;
  } catch (e) {
    console.error("booking: owner email failed", e);
    return false;
  }
}
