import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/env";
import { isAutomationJobSecret, runDueAutomations } from "@/server/jobs/automations";

/**
 * Works through due automation runs. Two callers:
 *   - Supabase pg_cron, every minute (POST), with the secret the database made for itself
 *     (app.job_secrets), checked with job_secret_valid().
 *   - Vercel Cron, once a day as a backstop (GET), with "Bearer <CRON_SECRET>".
 * Anything else is refused.
 */
export const maxDuration = 60;

async function authorized(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return false;
  const cron = serverEnv().CRON_SECRET;
  if (cron && token === cron) return true;
  return isAutomationJobSecret(token);
}

async function handle(request: NextRequest) {
  if (!(await authorized(request))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await runDueAutomations());
  } catch (e) {
    console.error("automations: run failed", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
