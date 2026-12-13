import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/env";
import { runAiMaintenance } from "@/server/jobs/ai-maintenance";
import { runMorningBriefings } from "@/server/jobs/ai-morning-briefing";
import { runWeeklyInsights } from "@/server/jobs/ai-weekly-insights";

export const maxDuration = 300;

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
    const maintenance = await runAiMaintenance();
    // Weekly insights run after housekeeping, inside the time this function is allowed.
    let weekly: unknown = null;
    try {
      weekly = await runWeeklyInsights({ budgetMs: 200_000 });
    } catch (e) {
      console.error("ai-maintenance: weekly insights failed", e);
    }
    // Morning briefings share what time is left.
    let briefings: unknown = null;
    try {
      briefings = await runMorningBriefings({ budgetMs: 60_000 });
    } catch (e) {
      console.error("ai-maintenance: morning briefings failed", e);
    }
    return NextResponse.json({ maintenance, weekly, briefings });
  } catch (e) {
    console.error("ai-maintenance: run failed", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
