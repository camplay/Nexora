import { z } from "zod";
import { UNTRUSTED_RULE } from "@/server/ai/context/untrusted";

/**
 * The morning briefing: a short read of today for an owner or admin, written once a day by
 * the nightly AI job from today's agenda and the "Needs a look" signals. It sees counts,
 * customer names, services and times, never message text. Versioned through FEATURES.
 */

export const BRIEFING_MAX_POINTS = 6;

export const briefingSchema = z.object({
  headline: z.string().max(160).describe("One sentence on the shape of today."),
  points: z.array(z.object({
    text: z.string().max(220),
    path: z.string().nullable().describe("One of the paths listed in <links> that this point is about, or null."),
  })).max(BRIEFING_MAX_POINTS),
});
export type Briefing = z.output<typeof briefingSchema>;

export function briefingSystem(business: string) {
  return [
    `You write the morning briefing for the owner of ${business}: what today looks like and what needs attention first.`,
    `Give one headline and up to ${BRIEFING_MAX_POINTS} short points, most important first. Cover today's appointments (how many, first one, any gaps or tight spots), then anything in <signals> that is slipping. If the day is quiet, say so in one point; don't pad.`,
    "Use only what is given. Don't invent customers, numbers or causes. Don't print ids. When a point is about something in <links>, put that path in path; otherwise null.",
    "Write in plain, friendly American English. Be brief and specific.",
    UNTRUSTED_RULE,
  ].join("\n\n");
}

/** Keeps only points whose path is one the briefing was offered (or none). */
export function cleanBriefing(b: Briefing, allowed: ReadonlySet<string>): Briefing {
  return {
    headline: b.headline.trim(),
    points: b.points.slice(0, BRIEFING_MAX_POINTS)
      .filter((p) => p.text.trim())
      .map((p) => ({ text: p.text.trim(), path: p.path && allowed.has(p.path) ? p.path : null })),
  };
}
