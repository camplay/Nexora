import { z } from "zod";

/**
 * How the assistant asks to look something up. One flat shape (every field present, unused
 * ones empty) works well with structured outputs; each read tool then checks the fields it
 * needs with its own strict schema and refuses anything else.
 */

export const READ_TOOL_NAMES = ["find_customers", "customer_details", "leads", "appointments", "conversations", "overdue_tasks", "metrics"] as const;
export type ReadToolName = (typeof READ_TOOL_NAMES)[number];

export const lookupSchema = z.object({
  tool: z.enum(READ_TOOL_NAMES),
  text: z.string().max(80).describe("Search words, or a record id from a [kind:id] reference. Empty if the tool doesn't need it."),
  days: z.number().int().min(-365).max(365).describe("A number of days, if the tool needs one; otherwise 0."),
  only: z.enum(["any", "open", "won", "lost", "unread"]).describe("A filter, if the tool takes one; otherwise any."),
});
export type Lookup = z.output<typeof lookupSchema>;
