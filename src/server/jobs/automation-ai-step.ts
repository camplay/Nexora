import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";
import { businessFacts, nowIn } from "@/server/ai/context/business";
import { conversationTranscript, customerDossier, ref } from "@/server/ai/context/records";
import { AiError, AiRefusedError } from "@/server/ai/errors";
import { aiAvailable, runAi, type AiCaller } from "@/server/ai/gateway";
import { proposeAction } from "@/server/ai/actions/execute";
import { AUTOMATION_AI_ACTIONS, automationAiSchema, automationAiSystem } from "@/server/ai/prompts/business-ai";
import { toProposal } from "@/server/ai/prompts/proposals";
import type { AiTask, Trigger } from "@/lib/automations";

/**
 * The "Ask AI" step in automations (called by ./automations.ts). AI reads the
 * customer's record and suggests actions; it never acts directly. Suggestions go through the
 * AI action queue, so the business's AI settings decide what waits for approval.
 *
 * Never throws: the runner retries a run that throws, and a retried AI step must not charge
 * twice. Every outcome is a short result string for the run's history instead. The same run
 * and step always use the same idempotency key, so a retry after a crash is refused as a
 * duplicate rather than charged again.
 */

const EVENTS: Record<Trigger, string> = {
  lead_created: "A new lead came in.",
  lead_stage_changed: "A lead moved to another stage.",
  appointment_booked: "An appointment was booked.",
  appointment_completed: "A job was marked completed.",
  appointment_cancelled: "An appointment was cancelled.",
};

const REASONS: Record<string, string> = {
  insufficient_credits: "no credits",
  ai_off: "AI is switched off",
  ai_off_platform: "AI is paused",
  feature_off: "this AI feature is switched off",
  business_inactive: "account not active",
  billing_hold: "billing hold",
  rate_limited: "too many AI requests",
  daily_limit: "AI daily limit reached",
  busy: "AI busy",
  duplicate: "already ran",
};

export async function runAutomationAiStep(input: {
  runId: string;
  stepIndex: number;
  tenantId: string;
  contactId: string;
  leadId: string | null;
  trigger: Trigger;
  task: AiTask;
  instructions: string;
}): Promise<string> {
  if (!aiAvailable()) return "skipped: AI isn't connected";
  const caller: AiCaller = { kind: "system", tenantId: input.tenantId, trigger: { type: "automation", id: input.runId } };
  try {
    const db = createServiceRoleClient();
    const facts = await businessFacts(db, input.tenantId);
    const dossier = await customerDossier(db, input.tenantId, input.contactId, facts.timezone);
    if (!dossier) return "skipped: customer not found";
    let context = dossier.text;
    if (input.task === "reply" || input.task === "follow_up") {
      const { data: conv } = await db.from("conversations").select("id").eq("tenant_id", input.tenantId).eq("contact_id", input.contactId)
        .order("last_message_at", { ascending: false }).limit(1).maybeSingle();
      const transcript = conv ? await conversationTranscript(db, input.tenantId, conv.id as string, facts.timezone) : null;
      if (conv && transcript) {
        context += `\n\n## Text conversation ${ref(dossier.known, "conversation", conv.id as string, dossier.contactName)}\n${transcript.text}`;
      }
    }
    const r = await runAi(caller, "automation_ai", {
      system: automationAiSystem(facts.name, input.task, input.instructions),
      content: `<business>\n${facts.text}\n</business>\n\nNow: ${nowIn(facts.timezone)}\n\n<event>\n${EVENTS[input.trigger]}\n</event>\n\n<context>\n${context}\n</context>`,
      schema: automationAiSchema,
      idempotencyKey: `automation:${input.runId}:${input.stepIndex}`,
    });
    let made = 0;
    for (const [i, p] of r.data.actions.entries()) {
      const action = toProposal(p, {
        known: dossier.known, allowed: AUTOMATION_AI_ACTIONS[input.task], stageIds: dossier.stageIds,
        usageId: r.usageId, key: `${r.usageId}:${i}`,
      });
      if (!action) continue;
      try {
        const res = await proposeAction(caller, { ...action, leadId: action.leadId ?? input.leadId });
        if (res.id) made += 1;
      } catch (e) {
        console.error("automation ai: proposal dropped", p.type, e instanceof Error ? e.message : e);
      }
    }
    const what = r.data.result.trim().slice(0, 160) || "AI step done";
    return made ? `${what} (${made} suggestion${made === 1 ? "" : "s"})` : what;
  } catch (e) {
    if (e instanceof AiRefusedError) return `skipped: ${REASONS[e.reason] ?? e.reason}`;
    console.error("automation ai: step failed", input.runId, e instanceof Error ? e.message : e);
    return e instanceof AiError ? "skipped: AI request failed" : "skipped: AI step failed";
  }
}
