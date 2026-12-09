import { recordWebsiteTouch } from "@/server/integrations/marketing-touch";
import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { publicEnv } from "@/env";
import { siteBookingSchema, type BookingResult } from "@/lib/booking";
import { book, BookingRejected, bookingOptions, emailOwnersNewBooking, manageUrl, newManageToken } from "@/server/integrations/booking";
import { textsForNewBooking } from "@/server/integrations/booking-texts";
import { hashIp, turnstileRequired, verifyTurnstile } from "@/server/integrations/site-forms";

/**
 * Website booking. Public: visitors of any live site call this (the proxy lets /api/booking
 * through on client domains). GET lists the bookable services; POST books a time.
 * Order for POST: size and field checks, honeypot, Turnstile, then the database, which
 * rate-limits, re-checks the time is free and refuses double bookings.
 */

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const site = z.uuid().safeParse(request.nextUrl.searchParams.get("site"));
  if (!site.success) return NextResponse.json({ error: "Unknown site." }, { status: 400, headers: noStore });
  try {
    return NextResponse.json(await bookingOptions(site.data), { headers: noStore });
  } catch (e) {
    if (e instanceof BookingRejected) return NextResponse.json({ error: e.message }, { status: e.status, headers: noStore });
    console.error("booking: options failed", e);
    return NextResponse.json({ error: "Online booking isn't available right now." }, { status: 500, headers: noStore });
  }
}

export async function POST(request: NextRequest) {
  const reply = (body: BookingResult, status = 200) => NextResponse.json(body, { status, headers: noStore });

  if (Number(request.headers.get("content-length") ?? 0) > 20_000) return reply({ ok: false, error: "That's too much text." }, 413);
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return reply({ ok: false, error: "Please check the form and try again." }, 400);
  }
  const parsed = siteBookingSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0] ?? "form")] ??= issue.message;
    return reply({ ok: false, error: "Please check the highlighted fields.", fieldErrors }, 400);
  }
  const data = parsed.data;

  // Bots that fill the hidden field get an error that looks ordinary, and nothing is booked.
  if (data.website) return reply({ ok: false, error: "Please call us to book." }, 400);

  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const origin = request.headers.get("origin");
  const host = origin ? (URL.parse(origin)?.hostname ?? null) : null;
  if (turnstileRequired(host) && !(await verifyTurnstile(data.turnstileToken, ip))) {
    return reply({ ok: false, error: "We couldn't confirm you're not a robot. Please try again." }, 400);
  }

  const { token, hash } = newManageToken();
  try {
    const result = await book(data, hash, hashIp(ip, data.siteId));
    const link = manageUrl(result, token, publicEnv.NEXT_PUBLIC_SITE_URL);
    // Email and texts go out after the visitor has their answer; they never undo a booking.
    after(() => recordWebsiteTouch({ siteId: data.siteId, kind: "booking", appointmentId: result.appointment_id, touch: data.touch }));
    after(async () => {
      await emailOwnersNewBooking(result, data, publicEnv.NEXT_PUBLIC_SITE_URL);
      await textsForNewBooking(result, data, link);
    });
    return reply({ ok: true, startsAt: result.starts_at, serviceName: result.service_name, timezone: result.timezone, manageUrl: link });
  } catch (e) {
    if (e instanceof BookingRejected) return reply({ ok: false, error: e.message, slotTaken: e.slotTaken }, e.status);
    console.error("booking: book failed", e);
    return reply({ ok: false, error: "Sorry, the booking didn't go through. Please call us instead." }, 500);
  }
}
