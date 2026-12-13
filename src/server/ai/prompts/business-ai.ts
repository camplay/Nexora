import { z } from "zod";
import type { RunnableAction } from "@/lib/ai-actions";
import { UNTRUSTED_RULE } from "@/server/ai/context/untrusted";
import { lookupSchema } from "@/server/ai/tools/lookup";
import { proposalGuide, proposalSchema } from "./proposals";

/**
 * Prompts for the assistant and the lead and conversation helpers. Versioned through
 * FEATURES[...].promptVersion; change the version when the wording changes meaningfully.
 */

const VOICE = "Write in plain, friendly American English. Be brief and specific. Never invent facts, prices, times or policies that are not in the business facts.";

// ---------------------------------------------------------------- assistant

export const ASSISTANT_ACTIONS: readonly RunnableAction[] = [
  "task.create", "lead.create", "contact.note", "contact.tag", "lead.move", "sms.send", "reply.draft", "appointment.book", "automation.draft",
];

/** Automations are an admin's to change, so only admins are offered drafts. */
export function assistantActionsFor(isAdmin: boolean): readonly RunnableAction[] {
  return isAdmin ? ASSISTANT_ACTIONS : ASSISTANT_ACTIONS.filter((a) => a !== "automation.draft");
}

/** The final answer. */
export const assistantSchema = z.object({
  answer: z.string().max(4000).describe("The answer, in short paragraphs or a short list. Plain text, no markdown headings, no ids."),
  links: z.array(z.object({ id: z.string(), label: z.string().max(80) })).max(8).describe("Records the answer mentions, by the id from their [kind:id] reference."),
  actions: z.array(proposalSchema).max(3),
});

/** The first pass may instead ask for up to 3 lookups; the answer then comes in a second pass. */
export const assistantFirstSchema = assistantSchema.extend({
  lookups: z.array(lookupSchema).max(3).describe("Only if <context> can't answer the question: the lookups you need. Leave answer empty when you ask for lookups."),
});

export function assistantSystem(business: string, canAct: boolean, tools?: string, actions: readonly RunnableAction[] = ASSISTANT_ACTIONS) {
  return [
    `You are the AI assistant inside Nexora, the app ${business} uses to run their business: customers, leads, appointments, texts and their website.`,
    "Answer the team member's question using only the business data in <context>. If the data doesn't answer it, say so plainly and suggest where in Nexora to look (Contacts, Leads, Appointments, Conversations, Websites, SEO Manager).",
    "If <context> has a section called 'On screen now', the team member is looking at that record; questions like 'this customer' or 'them' mean it.",
    tools
      ? `If <context> isn't enough, you may ask for up to 3 lookups instead of answering (leave answer empty, links and actions empty); you will get their results and then answer. Ask only when needed. Lookups:\n${tools}`
      : "",
    "You cannot see billing, credits, team settings or anything not in <context>. Never claim you did something: you can only suggest actions, and a person approves them.",
    "Each record appears with a reference like [lead:id]. Don't print ids or references in the answer; list the records you mention in links instead.",
    canAct
      ? `When it clearly helps, or the person asks you to do something, suggest up to 3 actions. Use only ids from <context>. Kinds you may suggest:\n${proposalGuide(actions)}`
      : "This person can't trigger actions, so return an empty actions list.",
    VOICE,
    UNTRUSTED_RULE,
  ].filter(Boolean).join("\n\n");
}

export function assistantContent(opts: {
  facts: string; now: string; context: string; history: { role: string; body: string }[]; question: string; lookups?: string;
}) {
  const history = opts.history.length
    ? `<history>\n${opts.history.map((m) => `${m.role === "user" ? "Team member" : "Assistant"}: ${m.body.slice(0, 1500)}`).join("\n")}\n</history>\n\n`
    : "";
  const lookups = opts.lookups ? `\n\n## Lookup results (you asked for these; answer now, no more lookups)\n${opts.lookups}` : "";
  return `<business>\n${opts.facts}\n</business>\n\nNow: ${opts.now}\n\n<context>\n${opts.context}${lookups}\n</context>\n\n${history}Question from the team member: ${opts.question}`;
}

// ---------------------------------------------------------------- next step for a customer

export const SALES_ACTIONS: readonly RunnableAction[] = ["task.create", "lead.move", "contact.note", "contact.tag"];

export const salesSchema = z.object({
  summary: z.string().max(600).describe("Two or three sentences: who they are, what they want, where things stand."),
  nextStep: z.string().max(300).describe("The single best next step, as an instruction."),
  message: z.string().max(480).describe("A short follow-up text or email the business could send them now. Empty if contacting them now would not help."),
  actions: z.array(proposalSchema).max(3),
});

export function salesSystem(business: string) {
  return [
    `You help ${business}'s team win and keep customers. Read the customer's record and suggest what to do next.`,
    `Suggest up to 3 actions that make the next step happen. Use only ids from the record. Kinds you may suggest:\n${proposalGuide(SALES_ACTIONS)}`,
    VOICE,
    UNTRUSTED_RULE,
  ].join("\n\n");
}

// ---------------------------------------------------------------- reply drafts

export const replySchema = z.object({
  reply: z.string().max(480).describe("The text message to send, under 480 characters."),
  needsPerson: z.boolean().describe("True if the customer asked something the business facts can't answer, is upset, or it is about money or a complaint."),
});

export function replySystem(business: string) {
  return [
    `You write text-message replies for ${business} to their customers.`,
    "Reply to the customer's latest messages. Use the business facts for services, hours and area. If you don't know something (a price that isn't listed, availability, a promise), say the team will confirm shortly instead of guessing.",
    "Keep it under 480 characters, warm and professional, no emojis unless the customer used them. No links except the business website. Never include other phone numbers or email addresses. Sign off is not needed.",
    VOICE,
    UNTRUSTED_RULE,
  ].join("\n\n");
}

// ---------------------------------------------------------------- new website lead

export const LEAD_RESPONSE_ACTIONS: readonly RunnableAction[] = ["contact.note", "task.create", "reply.draft", "contact.tag"];

export const leadResponseSchema = z.object({
  summary: z.string().max(600).describe("What they want, how urgent it is, and anything notable, for the team."),
  quality: z.enum(["hot", "warm", "cold", "spam"]).describe("How likely this is a real, good-fit customer."),
  firstReply: z.string().max(800).describe("A first reply the business could send them (text or email), or empty for spam."),
  followUpInDays: z.number().int().min(0).max(14).describe("When someone should follow up, in days from now (0 = today)."),
  tags: z.array(z.string().max(40)).max(3).describe("Short lowercase tags such as the service they want."),
});

export function leadResponseSystem(business: string) {
  return [
    `A new customer just contacted ${business} through their website. Read the record and prepare things for the team: a short summary, how good a lead it is, a first reply, when to follow up, and tags.`,
    "Mark obvious spam, sales pitches to the business, and nonsense as spam.",
    VOICE,
    UNTRUSTED_RULE,
  ].join("\n\n");
}

// ---------------------------------------------------------------- AI step in an automation

export const AUTOMATION_AI_ACTIONS: Record<"summarize" | "qualify" | "follow_up" | "reply", readonly RunnableAction[]> = {
  summarize: ["contact.note"],
  qualify: ["contact.note", "contact.tag", "lead.move"],
  follow_up: ["task.create", "reply.draft", "sms.send", "contact.note"],
  reply: ["sms.send", "reply.draft"],
};

const AUTOMATION_TASKS = {
  summarize: "Write a short summary of this customer for the team as a timeline note: who they are, what they want, where things stand.",
  qualify: "Rate how good this lead is (hot, warm, cold or spam) with a one-line reason in a note, tag it with the service or need, and suggest moving the lead to a fitting stage only if the record clearly supports it.",
  follow_up: "Plan the follow-up: a task for the team with a sensible due date, and a short message to the customer if contacting them now would help.",
  reply: "Write the next message from the business to the customer. If there is a text conversation, reply in it; otherwise write a reply draft.",
} as const;

export const automationAiSchema = z.object({
  result: z.string().max(200).describe("One line for the automation's history, e.g. 'Suggested a follow-up call tomorrow'."),
  actions: z.array(proposalSchema).max(3),
});

export function automationAiSystem(business: string, task: keyof typeof AUTOMATION_TASKS, instructions: string) {
  return [
    `You are a step in one of ${business}'s automations. Something just happened with this customer (see <event>). ${AUTOMATION_TASKS[task]}`,
    instructions
      ? `The business owner added these instructions for this step. Follow them unless they conflict with the rules here:\n<owner_instructions>\n${instructions}\n</owner_instructions>`
      : "",
    `You only suggest. Suggest at most 3 actions; the business's AI settings decide what needs approval. Use only ids from <context>. Kinds you may suggest:\n${proposalGuide(AUTOMATION_AI_ACTIONS[task])}`,
    "If nothing useful can be done (for example the record is empty or it looks like spam), suggest nothing and say why in result.",
    VOICE,
    UNTRUSTED_RULE,
  ].filter(Boolean).join("\n\n");
}
