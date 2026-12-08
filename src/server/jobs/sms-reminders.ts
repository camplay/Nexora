import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";
import { messagingAccount, sendSms, smsText } from "@/server/integrations/twilio";

/**
 * Day-before reminders. Claims every scheduled appointment that starts tomorrow (in its
 * business's time zone) whose customer agreed to texts, and texts them. Claiming marks the
 * appointment, so a second run the same day sends nothing twice.
 */
export async function sendDueReminders() {
  const { data, error } = await createServiceRoleClient().rpc("sms_claim_reminders", { p_limit: 500 });
  if (error) throw new Error(error.message);
  const due = (data ?? []) as {
    appointment_id: string;
    tenant_id: string;
    phone: string;
    service_name: string;
    starts_at: string;
    timezone: string;
    business_name: string;
    site_slug: string | null;
    primary_domain: string | null;
  }[];
  const counts: Record<string, number> = {};
  for (const r of due) {
    try {
      const acct = await messagingAccount(r.tenant_id);
      if (!acct?.send_reminders) continue;
      const res = await sendSms({
        tenantId: r.tenant_id,
        to: r.phone,
        kind: "reminder",
        appointmentId: r.appointment_id,
        // The link's secret isn't stored, so reminders point people to reply instead.
        body: smsText.reminder({ business: r.business_name, service: r.service_name, startsAt: r.starts_at, tz: r.timezone, manageUrl: null }),
      });
      counts[res.status] = (counts[res.status] ?? 0) + 1;
    } catch (e) {
      counts.error = (counts.error ?? 0) + 1;
      console.error("reminders: send failed", r.appointment_id, e);
    }
  }
  return { claimed: due.length, ...counts };
}
