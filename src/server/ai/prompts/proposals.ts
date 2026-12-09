import { z } from "zod";
import { ACTION_PARAMS, isRunnable, type RunnableAction } from "@/lib/ai-actions";
import type { ProposeInput } from "@/server/ai/actions/execute";
import type { KnownRecords } from "@/server/ai/context/records";

/**
 * How AI answers say "I suggest doing X". A flat shape (every field present, unused ones
 * null) works well with structured outputs; toProposal() turns it into an action and drops
 * anything that points at a record the prompt didn't contain.
 */
export const proposalSchema = z.object({
  type: z.enum(["task.create", "lead.create", "contact.note", "contact.tag", "contact.update", "lead.move", "sms.send", "reply.draft"]),
  summary: z.string().max(200).describe("One line a person reads to decide, e.g. 'Call Pat back about the spring cleanup quote'."),
  contactId: z.string().nullable(),
  leadId: z.string().nullable(),
  stageId: z.string().nullable(),
  conversationId: z.string().nullable(),
  title: z.string().max(200).nullable().describe("Task or lead title."),
  body: z.string().max(1600).nullable().describe("Note, text or reply wording."),
  tags: z.array(z.string().max(40)).max(5),
  dueInDays: z.number().int().min(0).max(60).nullable(),
});
export type Proposal = z.output<typeof proposalSchema>;

export function proposalGuide(types: readonly RunnableAction[]) {
  const lines: Record<string, string> = {
    "task.create": "task.create: a follow-up task. Needs title; contactId/leadId if about a customer; dueInDays.",
    "lead.create": "lead.create: open a new lead for an existing customer. Needs contactId and title.",
    "contact.note": "contact.note: add a note to a customer's timeline. Needs contactId and body.",
    "contact.tag": "contact.tag: tag a customer. Needs contactId and tags (lowercase words).",
    "contact.update": "contact.update: correct a customer's details. Needs contactId; put the new value in body as 'field: value' only for name, email, phone or address.",
    "lead.move": "lead.move: move a lead to another stage. Needs leadId and stageId.",
    "sms.send": "sms.send: text the customer back in an existing conversation. Needs conversationId and body (under 480 characters, no links except the business's website, no other phone numbers or emails).",
    "reply.draft": "reply.draft: a reply draft for a person to send. Needs body; contactId or conversationId if known.",
  };
  return types.map((t) => `- ${lines[t]}`).join("\n");
}

const DAY = 86_400_000;

/** Turns one proposal into an action, or null if it is incomplete or points somewhere unknown. */
export function toProposal(
  p: Proposal,
  opts: { known: KnownRecords; allowed: readonly RunnableAction[]; stageIds?: Set<string>; usageId: string; key: string; now?: number },
): ProposeInput | null {
  if (!isRunnable(p.type) || !opts.allowed.includes(p.type)) return null;
  const isKind = (id: string | null, kind: string) => !!id && opts.known.get(id)?.kind === kind;
  const contactId = isKind(p.contactId, "contact") ? p.contactId : null;
  const leadId = isKind(p.leadId, "lead") ? p.leadId : null;
  const conversationId = isKind(p.conversationId, "conversation") ? p.conversationId : null;
  let params: Record<string, unknown>;
  switch (p.type) {
    case "task.create":
      params = { title: p.title, contactId, leadId, dueAt: p.dueInDays == null ? null : new Date((opts.now ?? Date.now()) + p.dueInDays * DAY).toISOString() };
      break;
    case "lead.create":
      if (!contactId) return null;
      params = { contactId, title: p.title };
      break;
    case "contact.note":
      if (!contactId) return null;
      params = { contactId, body: p.body };
      break;
    case "contact.tag":
      if (!contactId) return null;
      params = { contactId, tags: p.tags };
      break;
    case "contact.update": {
      if (!contactId || !p.body) return null;
      const m = /^\s*(name|email|phone|address)\s*:\s*(.+)$/i.exec(p.body);
      if (!m) return null;
      params = { contactId, [m[1].toLowerCase()]: m[2].trim() };
      break;
    }
    case "lead.move":
      if (!leadId || !p.stageId || !opts.stageIds?.has(p.stageId)) return null;
      params = { leadId, stageId: p.stageId };
      break;
    case "sms.send":
      if (!conversationId) return null;
      params = { conversationId, body: p.body };
      break;
    case "reply.draft":
      params = { body: p.body, ...(contactId ? { contactId } : {}), ...(conversationId ? { conversationId } : {}) };
      break;
    default:
      return null;
  }
  if (!ACTION_PARAMS[p.type].safeParse(params).success || !p.summary.trim()) return null;
  return { type: p.type, params, summary: p.summary.trim(), contactId, leadId, usageId: opts.usageId, idempotencyKey: opts.key };
}
