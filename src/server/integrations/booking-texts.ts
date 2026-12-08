import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";
import type { SiteBookingData } from "@/lib/booking";
import type { BookResult } from "./booking";
import { messagingAccount, recordConsent, sendSms, smsText } from "./twilio";

/**
 * Texts that follow website bookings: the customer's confirmation (only if they ticked the
 * box) and an alert to the owner. Runs after the response is sent and never throws, so a
 * texting problem can never break a booking.
 */

export async function textsForNewBooking(r: BookResult, data: SiteBookingData, manageUrl: string) {
  try {
    if (r.sms_opt_in) await recordConsent(r.tenant_id, r.customer_phone, "booking_form");
    const acct = await messagingAccount(r.tenant_id);
    if (!acct || acct.status !== "active") return;
    if (r.sms_opt_in && acct.send_confirmations) {
      await sendSms({
        tenantId: r.tenant_id,
        to: r.customer_phone,
        kind: "confirmation",
        appointmentId: r.appointment_id,
        body: smsText.confirmation({ business: r.business_name, service: r.service_name, startsAt: r.starts_at, tz: r.timezone, manageUrl }),
      });
    }
    if (acct.owner_alerts && acct.owner_alert_phone) {
      await sendSms({
        tenantId: r.tenant_id,
        to: acct.owner_alert_phone,
        kind: "owner_alert",
        appointmentId: r.appointment_id,
        body: smsText.ownerNewBooking({ name: data.name, phone: data.phone, service: r.service_name, startsAt: r.starts_at, tz: r.timezone }),
      });
    }
  } catch (e) {
    console.error("booking texts: new booking", e);
  }
}

/** After a customer moved or cancelled through their link. */
export async function textsForCustomerChange(appointmentId: string, cancelled: boolean, previousStartsAt: string) {
  try {
    const supabase = createServiceRoleClient();
    const { data: a } = await supabase
      .from("appointments")
      .select("id, tenant_id, service_name, starts_at, sms_opt_in, contact:contacts(name, phone), tenant:tenants(name, timezone)")
      .eq("id", appointmentId)
      .maybeSingle();
    if (!a) return;
    const appt = a as unknown as {
      id: string;
      tenant_id: string;
      service_name: string;
      starts_at: string;
      sms_opt_in: boolean;
      contact: { name: string; phone: string | null } | null;
      tenant: { name: string; timezone: string } | null;
    };
    const acct = await messagingAccount(appt.tenant_id);
    if (!acct || acct.status !== "active" || !appt.tenant) return;
    const tz = appt.tenant.timezone;
    const startsAt = cancelled ? previousStartsAt : appt.starts_at;
    if (appt.sms_opt_in && acct.send_confirmations && appt.contact?.phone) {
      const o = { business: appt.tenant.name, service: appt.service_name, startsAt, tz };
      await sendSms({
        tenantId: appt.tenant_id,
        to: appt.contact.phone,
        kind: "change",
        appointmentId: appt.id,
        body: cancelled ? smsText.cancelled(o) : smsText.rescheduled(o),
      });
    }
    if (acct.owner_alerts && acct.owner_alert_phone) {
      await sendSms({
        tenantId: appt.tenant_id,
        to: acct.owner_alert_phone,
        kind: "owner_alert",
        appointmentId: appt.id,
        body: smsText.ownerChange({ name: appt.contact?.name ?? "A customer", service: appt.service_name, startsAt, tz, cancelled }),
      });
    }
  } catch (e) {
    console.error("booking texts: change", e);
  }
}
