import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/env";
import { sendDueReminders } from "@/server/jobs/sms-reminders";

/**
 * Vercel Cron calls this once a day (see vercel.json) with "Authorization: Bearer
 * <CRON_SECRET>". Anything else is refused, and nothing runs until CRON_SECRET is set.
 */
export async function GET(request: NextRequest) {
  const secret = serverEnv().CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await sendDueReminders());
  } catch (e) {
    console.error("reminders: run failed", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
