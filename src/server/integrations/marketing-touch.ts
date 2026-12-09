import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";
import type { Touch } from "@/lib/marketing/touch";

/**
 * Saves where a website visitor came from, after their form or booking went through.
 * Never throws: attribution must not break a submission that already succeeded.
 */
export async function recordWebsiteTouch(input: {
  siteId: string;
  kind: "form" | "booking";
  contactId?: string | null;
  leadId?: string | null;
  appointmentId?: string | null;
  touch: Touch | undefined;
}): Promise<void> {
  try {
    const { error } = await createServiceRoleClient().rpc("marketing_record_touch", {
      p_site: input.siteId,
      p_kind: input.kind,
      p_contact: input.contactId ?? null,
      p_lead: input.leadId ?? null,
      p_appointment: input.appointmentId ?? null,
      p_touch: input.touch ?? {},
    });
    if (error) console.error("marketing: touch not saved", error.message);
  } catch (e) {
    console.error("marketing: touch not saved", e);
  }
}
