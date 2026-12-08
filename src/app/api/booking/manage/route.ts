import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { BookingRejected, cancelManaged, getManaged, isManageToken, managedSlots, rescheduleManaged } from "@/server/integrations/booking";
import { textsForCustomerChange } from "@/server/integrations/booking-texts";

/**
 * The customer's "change or cancel" link. The secret in the link is the only key: it is
 * hashed and looked up; the database decides whether a change is still allowed.
 */
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("slots"), token: z.string(), from: z.iso.date(), days: z.number().int().min(1).max(14).default(7) }),
  z.object({ action: z.literal("cancel"), token: z.string(), reason: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal("reschedule"), token: z.string(), startsAt: z.iso.datetime({ offset: true }) }),
]);

export async function POST(request: NextRequest) {
  const reply = (b: unknown, status = 200) => NextResponse.json(b, { status, headers: { "Cache-Control": "no-store" } });
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return reply({ ok: false, error: "Please try again." }, 400);
  }
  const parsed = body.safeParse(raw);
  if (!parsed.success || !isManageToken(parsed.data.token)) return reply({ ok: false, error: "We couldn't find that appointment." }, 404);
  const d = parsed.data;
  try {
    if (d.action === "slots") return reply({ ok: true, slots: await managedSlots(d.token, d.from, d.days) });
    const before = await getManaged(d.token);
    if (d.action === "cancel") {
      const r = await cancelManaged(d.token, d.reason || null);
      if (before) after(() => textsForCustomerChange(r.appointment_id, true, before.starts_at));
      return reply({ ok: true });
    }
    const r = await rescheduleManaged(d.token, d.startsAt);
    if (before) after(() => textsForCustomerChange(r.appointment_id, false, before.starts_at));
    return reply({ ok: true, startsAt: r.starts_at });
  } catch (e) {
    if (e instanceof BookingRejected) return reply({ ok: false, error: e.message, slotTaken: e.slotTaken }, e.status);
    console.error("booking: manage failed", e);
    return reply({ ok: false, error: "Sorry, that didn't work. Please call us." }, 500);
  }
}
