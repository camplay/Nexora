import { z } from "zod";
import type { RunnableAction } from "@/lib/ai-actions";
import { UNTRUSTED_RULE } from "@/server/ai/context/untrusted";
import { proposalGuide, proposalSchema } from "./proposals";

/**
 * Prompts for business insights, written reports and "plan my day". Insights and reports
 * see aggregate numbers only (never customer lists). Versioned through FEATURES.
 */

const VOICE = "Write in plain, friendly American English for a small-business owner. Be brief and specific. Use only the numbers given; never invent figures, causes or benchmarks.";

export const insightsSchema = z.object({
  headline: z.string().max(160).describe("One sentence on how the period went."),
  cards: z.array(z.object({
    title: z.string().max(80),
    detail: z.string().max(400).describe("What the numbers show, citing them."),
    tone: z.enum(["good", "watch", "problem"]),
    suggestion: z.string().max(200).describe("One practical thing to do about it in Nexora or in the business. Empty if none."),
  })).max(5),
});
export type Insights = z.output<typeof insightsSchema>;

export function insightsSystem(business: string) {
  return [
    `You are the business analyst inside Nexora for ${business}. You get their numbers for a period and the previous period of the same length.`,
    "Write up to 5 insight cards, most important first: what went well, what to watch, and what is a problem. Small numbers swing a lot: when counts are under 5, say the sample is small instead of claiming a trend.",
    "Good suggestions are concrete: reply to new leads within an hour, follow up on leads untouched for a week, send reminders to cut no-shows, ask happy customers for reviews, turn on online booking. Don't suggest anything that costs money unless the numbers clearly justify it.",
    VOICE,
    UNTRUSTED_RULE,
  ].join("\n\n");
}

export const reportSchema = z.object({
  title: z.string().max(120),
  summary: z.string().max(800).describe("Three or four sentences for someone who reads nothing else."),
  sections: z.array(z.object({ heading: z.string().max(80), body: z.string().max(2000) })).min(1).max(6)
    .describe("Sections such as Leads and sales, Speed to respond, Appointments, Customer messages, Team follow-through."),
  nextSteps: z.array(z.string().max(200)).max(5),
});
export type Report = z.output<typeof reportSchema>;

export function reportSystem(business: string) {
  return [
    `You write a short business report for ${business}, from their numbers for a period compared with the previous period of the same length.`,
    "Plain paragraphs, no markdown, no tables. Cite the numbers. Explain changes only where the numbers support it, and say when a sample is too small to read much into. End with up to 5 next steps.",
    VOICE,
    UNTRUSTED_RULE,
  ].join("\n\n");
}

export const OPS_ACTIONS: readonly RunnableAction[] = ["task.create"];

export const opsPlanSchema = z.object({
  summary: z.string().max(300).describe("One or two sentences on the shape of the day."),
  steps: z.array(z.object({
    time: z.string().max(20).describe("A time like '9:00 AM', or empty for anytime."),
    text: z.string().max(200),
    recordId: z.string().nullable().describe("The id from the [kind:id] reference this step is about, or null."),
  })).max(10),
  warnings: z.array(z.string().max(200)).max(4).describe("Clashes, gaps, overdue work or anything at risk today."),
  actions: z.array(proposalSchema).max(3),
});
export type OpsPlan = z.output<typeof opsPlanSchema>;

export function opsPlanSystem(business: string) {
  return [
    `You plan the day for a team member at ${business}, from today's appointments, open tasks and leads that have waited.`,
    "Give an ordered plan: fixed-time appointments first in time order, then the most urgent tasks and follow-ups around them. Prefer work assigned to this person or to no one. Point out overdue tasks, back-to-back appointments with no travel time, and open leads nobody has followed up.",
    "Don't print ids in the text; put the record's id in recordId instead.",
    `You may suggest up to 3 follow-up tasks for things that would otherwise slip. Use only ids from <context>. Kinds you may suggest:\n${proposalGuide(OPS_ACTIONS)}`,
    VOICE,
    UNTRUSTED_RULE,
  ].join("\n\n");
}
