import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";
import { sendSms } from "@/server/integrations/twilio";
import { renderTemplate, stepSchema, type Step, type Trigger } from "@/lib/automations";
import { runAutomationAiStep } from "./automation-ai-step";

/**
 * Works through automation runs that are due (Phase 7). Called every minute by Supabase
 * (pg_cron + pg_net) and once a day by Vercel Cron as a backstop; see
 * src/app/api/jobs/automations/route.ts.
 *
 * Each step's progress is saved BEFORE the step runs, so a crash can skip a step but never
 * sends the same text twice. Texts go through sms_queue(), so consent, STOP, monthly limits
 * and test mode (no Twilio keys) all apply.
 */

type Claimed = {
  run_id: string;
  tenant_id: string;
  step: number;
  steps: unknown[];
  trigger: Trigger;
  contact_id: string;
  contact_name: string;
  contact_phone: string | null;
  lead_id: string | null;
  appointment_id: string | null;
  business_name: string;
  timezone: string;
  review_url: string | null;
  service_name: string | null;
  starts_at: string | null;
};

/** True when the token is the database's own job secret (sent by pg_cron every minute). */
export async function isAutomationJobSecret(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return false;
  const { data } = await createServiceRoleClient().rpc("job_secret_valid", { p_name: "automations", p_secret: token });
  return data === true;
}

type Status = "waiting" | "running" | "done" | "stopped" | "failed";

export async function runDueAutomations(opts: { limit?: number; deadlineMs?: number } = {}) {
  const supabase = createServiceRoleClient();
  const deadline = Date.now() + (opts.deadlineMs ?? 45_000);
  const { data, error } = await supabase.rpc("automation_claim", { p_limit: opts.limit ?? 50 });
  if (error) throw new Error(error.message);
  const runs = (data ?? []) as Claimed[];
  const counts: Record<string, number> = { claimed: runs.length };
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);

  const progress = async (run: string, step: number, status: Status, entry: Record<string, unknown> | null, opts2: { runAt?: string; error?: string } = {}) => {
    const { error: e } = await supabase.rpc("automation_progress", {
      p_run: run, p_step: step, p_status: status, p_run_at: opts2.runAt ?? null, p_entry: entry, p_error: opts2.error ?? null,
    });
    if (e) throw new Error(e.message);
  };

  for (const r of runs) {
    if (Date.now() > deadline) break; // Left as "running"; its 5-minute claim runs out and it is picked up again.
    try {
      const outcome = await runOne(r, progress);
      bump(outcome);
    } catch (e) {
      bump("error");
      console.error("automations: run failed", r.run_id, e);
      // Leave it claimed; after the claim expires it is retried, up to 5 tries.
      await progress(r.run_id, r.step, "running", null, { error: e instanceof Error ? e.message : "failed" }).catch(() => {});
    }
  }
  return counts;
}

async function runOne(r: Claimed, progress: (run: string, step: number, status: Status, entry: Record<string, unknown> | null, o?: { runAt?: string; error?: string }) => Promise<void>) {
  const supabase = createServiceRoleClient();
  const ctx = { name: r.contact_name, business: r.business_name, reviewUrl: r.review_url, serviceName: r.service_name, startsAt: r.starts_at, timeZone: r.timezone };
  let i = r.step;
  while (i < r.steps.length) {
    const parsed = stepSchema.safeParse(r.steps[i]);
    if (!parsed.success) {
      await progress(r.run_id, i, "failed", { step: i, result: "step is damaged" }, { error: "step is damaged" });
      return "failed";
    }
    const step: Step = parsed.data;
    if (step.type === "wait") {
      const runAt = new Date(Date.now() + step.minutes * 60_000).toISOString();
      await progress(r.run_id, i + 1, "waiting", { step: i, type: "wait", result: `waiting until ${runAt}` }, { runAt });
      return "waiting";
    }
    // Save progress first: at most once.
    await progress(r.run_id, i + 1, "running", null);
    let result: string;
    if (step.type === "text") {
      const t = renderTemplate(step.body, ctx);
      if (!r.contact_phone) result = "skipped: no phone number";
      else if (!t.ok) result = `skipped: no ${t.missing.replace("_", " ")}`;
      else {
        const sent = await sendSms({ tenantId: r.tenant_id, to: r.contact_phone, body: t.text, kind: "automation", appointmentId: r.appointment_id });
        result = sent.status === "blocked" ? `not sent: ${sent.reason}` : sent.status;
      }
    } else if (step.type === "ai") {
      // Never throws; a retry of this step is refused as a duplicate, so it can't charge twice.
      result = await runAutomationAiStep({
        runId: r.run_id, stepIndex: i, tenantId: r.tenant_id, contactId: r.contact_id, leadId: r.lead_id,
        trigger: r.trigger, task: step.task, instructions: step.instructions,
      });
    } else {
      const rendered = step.type === "task" ? { ...step, title: lenient(step.title, ctx) } : step;
      const { data, error } = await supabase.rpc("automation_apply", { p_run: r.run_id, p_step: rendered });
      if (error) throw new Error(error.message);
      result = String(data);
    }
    await progress(r.run_id, i + 1, "running", { step: i, type: step.type, result });
    i += 1;
  }
  await progress(r.run_id, i, "done", null);
  return "done";
}

/** Fills placeholders it can and drops the rest (for task titles). */
function lenient(text: string, ctx: Parameters<typeof renderTemplate>[1]) {
  const r = renderTemplate(text, ctx);
  if (r.ok) return r.text;
  return text.replace(/\{(\w+)\}/g, (w, k: string) => {
    const one = renderTemplate(`{${k}}`, ctx);
    return one.ok ? one.text : "";
  }).replace(/\s{2,}/g, " ").trim() || "Follow up";
}
