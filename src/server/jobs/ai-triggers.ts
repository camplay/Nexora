import "server-only";
import { createServiceRoleClient } from "@/server/db/admin";
import { proposeAction } from "@/server/ai/actions/execute";
import { businessFacts, nowIn } from "@/server/ai/context/business";
import { conversationTranscript, customerDossier } from "@/server/ai/context/records";
import { AiRefusedError } from "@/server/ai/errors";
import { aiAvailable, runAi, type AiCaller } from "@/server/ai/gateway";
import { leadResponseSchema, leadResponseSystem, replySchema, replySystem } from "@/server/ai/prompts/business-ai";

/**
 * AI that runs by itself when something happens: a new website lead, or a customer texting
 * in. Both are off until an owner or admin switches them on (AI > Settings), and both are
 * charged to the business's credits like everything else. If there aren't enough credits
 * the AI step is skipped (logged as refused) and the rest still happens: the lead is still
 * created and the text is still saved. Nothing is queued to charge later.
 *
 * AI never acts here directly: it proposes actions, and the business's autonomy settings
 * decide whether a person approves them first.
 */

async function enabled(tenantId: string, feature: "lead_response" | "reply_draft") {
  if (!aiAvailable()) return false;
  const { data } = await createServiceRoleClient().from("ai_settings").select("enabled, background").eq("tenant_id", tenantId).maybeSingle();
  return !!data?.enabled && (data.background as Record<string, unknown> | null)?.[feature] === true;
}

function logSkip(what: string, e: unknown) {
  if (e instanceof AiRefusedError) console.info(`ai: ${what} skipped (${e.reason})`);
  else console.error(`ai: ${what} failed`, e instanceof Error ? e.message : e);
}

/** A website form created or updated a lead: summarise it, plan a follow-up, draft a reply. */
export async function respondToNewLead(input: { tenantId: string; contactId: string; leadId: string | null }) {
  if (!(await enabled(input.tenantId, "lead_response"))) return;
  const trigger = { type: "site_form", id: input.leadId ?? input.contactId };
  const caller: AiCaller = { kind: "system", tenantId: input.tenantId, trigger };
  try {
    const db = createServiceRoleClient();
    const facts = await businessFacts(db, input.tenantId);
    const dossier = await customerDossier(db, input.tenantId, input.contactId, facts.timezone);
    if (!dossier) return;
    const r = await runAi(caller, "lead_response", {
      system: leadResponseSystem(facts.name),
      content: `<business>\n${facts.text}\n</business>\n\nNow: ${nowIn(facts.timezone)}\n\n<context>\n${dossier.text}\n</context>`,
      schema: leadResponseSchema,
      idempotencyKey: `lead_response:${trigger.id}`,
    });
    const d = r.data;
    const base = { contactId: input.contactId, leadId: input.leadId, usageId: r.usageId };
    const label = d.quality === "spam" ? "Looks like spam" : `${d.quality[0].toUpperCase()}${d.quality.slice(1)} lead`;
    await proposeAction(caller, {
      ...base, type: "contact.note", params: { contactId: input.contactId, body: `${label}. ${d.summary}`.slice(0, 5000) },
      summary: `Add AI summary of ${dossier.contactName}'s message`, idempotencyKey: `${r.usageId}:note`,
    });
    if (d.quality === "spam") return;
    if (d.tags.length) {
      await proposeAction(caller, {
        ...base, type: "contact.tag", params: { contactId: input.contactId, tags: d.tags.map((t) => t.toLowerCase()) },
        summary: `Tag ${dossier.contactName}: ${d.tags.join(", ")}`, idempotencyKey: `${r.usageId}:tag`,
      });
    }
    await proposeAction(caller, {
      ...base, type: "task.create",
      params: { title: `Follow up with ${dossier.contactName}`.slice(0, 200), contactId: input.contactId, leadId: input.leadId,
        dueAt: new Date(Date.now() + d.followUpInDays * 86_400_000).toISOString() },
      summary: `Follow up with ${dossier.contactName} ${d.followUpInDays === 0 ? "today" : `in ${d.followUpInDays} day${d.followUpInDays === 1 ? "" : "s"}`}`,
      idempotencyKey: `${r.usageId}:task`,
    });
    if (d.firstReply.trim()) {
      await proposeAction(caller, {
        ...base, type: "reply.draft", params: { contactId: input.contactId, body: d.firstReply.trim().slice(0, 1600) },
        summary: `First reply to ${dossier.contactName}`, idempotencyKey: `${r.usageId}:reply`,
      });
    }
  } catch (e) {
    logSkip("lead response", e);
  }
}

/** A customer texted in: draft a reply, and propose sending it (the business's mode decides). */
export async function replyToInboundText(input: { tenantId: string; from: string; messageSid: string }) {
  if (!(await enabled(input.tenantId, "reply_draft"))) return;
  const caller: AiCaller = { kind: "system", tenantId: input.tenantId, trigger: { type: "sms_inbound", id: input.messageSid } };
  try {
    const db = createServiceRoleClient();
    const { data: conv } = await db.from("conversations").select("id").eq("tenant_id", input.tenantId).eq("phone", input.from).maybeSingle();
    if (!conv) return;
    const facts = await businessFacts(db, input.tenantId);
    const convo = await conversationTranscript(db, input.tenantId, conv.id as string, facts.timezone);
    if (!convo) return;
    const r = await runAi(caller, "reply_draft", {
      system: replySystem(facts.name),
      content: `<business>\n${facts.text}\n</business>\n\nNow: ${nowIn(facts.timezone)}\n\n<context>\n${convo.text}\n</context>\n\nWrite the next reply from the business.`,
      schema: replySchema,
      idempotencyKey: `sms_reply:${input.messageSid}`,
    });
    const who = convo.contactId ? "the customer" : input.from;
    await proposeAction(caller, {
      type: r.data.needsPerson ? "reply.draft" : "sms.send",
      params: r.data.needsPerson
        ? { conversationId: conv.id, ...(convo.contactId ? { contactId: convo.contactId } : {}), body: r.data.reply }
        : { conversationId: conv.id, body: r.data.reply },
      summary: r.data.needsPerson ? `Reply draft for ${who} (needs a person)` : `Text ${who} back`,
      contactId: convo.contactId,
      usageId: r.usageId,
      idempotencyKey: `${r.usageId}:reply`,
    });
  } catch (e) {
    logSkip("text reply", e);
  }
}
