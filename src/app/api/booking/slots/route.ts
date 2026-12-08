import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { BookingRejected, bookingSlots } from "@/server/integrations/booking";

/** Open start times for a service on a live site, for up to 14 days from a date. */
const query = z.object({
  site: z.uuid(),
  service: z.uuid(),
  from: z.iso.date(),
  days: z.coerce.number().int().min(1).max(14).default(7),
});

export async function GET(request: NextRequest) {
  const q = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!q.success) return NextResponse.json({ error: "Pick a service and date." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  try {
    const slots = await bookingSlots(q.data.site, q.data.service, q.data.from, q.data.days);
    return NextResponse.json({ slots }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof BookingRejected) return NextResponse.json({ error: e.message }, { status: e.status, headers: { "Cache-Control": "no-store" } });
    console.error("booking: slots failed", e);
    return NextResponse.json({ error: "Couldn't load open times. Please try again." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
