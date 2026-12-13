import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { contactSearchFilter, formatPhone } from "@/lib/crm";
import { roleAtLeast, type MemberRole } from "@/server/auth/roles";
import { when } from "@/server/ai/context/business";
import { customerDossier, name, ref, type KnownRecords } from "@/server/ai/context/records";
import { untrusted } from "@/server/ai/context/untrusted";
import { READ_TOOL_NAMES, lookupSchema, type Lookup, type ReadToolName } from "./lookup";

/**
 * Read tools the assistant may ask for when the snapshot it was given isn't enough. Each one
 * is a typed, capped query run with the asking member's own Supabase client, so RLS limits it
 * to what that person can already see. There is no free-form SQL and no way to name a table.
 *
 * Results use the same [kind:id] references as the rest of the prompt and add to `known`, so
 * the answer can link only to records a tool really returned.
 */

export { READ_TOOL_NAMES, lookupSchema, type Lookup, type ReadToolName };

const DAY = 86_400_000;
const uuid = z.string().uuid();

export type ToolEnv = { db: SupabaseClient; tenantId: string; timezone: string; role: MemberRole; known: KnownRecords; now?: number };

type ToolDef = {
  /** Shown to the model. */
  guide: string;
  minRole: MemberRole;
  /** Turns the flat lookup into this tool's arguments, or null if they don't fit. */
  args: (l: Lookup) => unknown;
  run: (env: ToolEnv, args: never) => Promise<string>;
};

const money = (cents: unknown) => (cents == null ? "" : ` worth $${Math.round(Number(cents) / 100)}`);
const contactOf = (row: { contact?: unknown }) => row.contact as { id: string; name: string } | null;

function customerRef(env: ToolEnv, c: { id: string; name: string } | null) {
  return c ? `; customer ${ref(env.known, "contact", c.id, c.name)} ${name(c.name)}` : "";
}

const searchArgs = z.object({ query: z.string().trim().min(2).max(80) }).strict();
const idArgs = z.object({ id: uuid }).strict();
const leadArgs = z.object({ only: z.enum(["open", "won", "lost", "any"]), days: z.number().int().min(1).max(365).nullable() }).strict();
const apptArgs = z.object({ days: z.number().int().min(-90).max(90) }).strict();
const convArgs = z.object({ unreadOnly: z.boolean() }).strict();
const metricArgs = z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]) }).strict();
const noArgs = z.object({}).strict();

export const READ_TOOLS: Record<ReadToolName, ToolDef> = {
  find_customers: {
    guide: "find_customers: customers whose name, email or phone matches. text = the words or digits to search.",
    minRole: "viewer",
    args: (l) => searchArgs.safeParse({ query: l.text }).data ?? null,
    async run(env, args: z.output<typeof searchArgs>) {
      const filter = contactSearchFilter(args.query);
      if (!filter) return "No search words.";
      const { data, error } = await env.db.from("contacts").select("id, name, phone, email, tags, created_at")
        .eq("tenant_id", env.tenantId).or(filter).order("created_at", { ascending: false }).limit(15);
      if (error) throw new Error(error.message);
      return (data ?? []).map((c) =>
        `- ${ref(env.known, "contact", c.id as string, String(c.name))} ${name(c.name)}${c.phone ? `; phone ${formatPhone(c.phone as string)}` : ""}${c.email ? `; email ${untrusted("customer_email", c.email as string)}` : ""}${(c.tags as string[]).length ? `; tags ${(c.tags as string[]).join(", ")}` : ""}; added ${when(c.created_at as string, env.timezone)}`,
      ).join("\n") || "No customers match.";
    },
  },
  customer_details: {
    guide: "customer_details: one customer's leads, timeline, appointments and tasks. text = the customer's id from a [contact:id] reference.",
    minRole: "viewer",
    args: (l) => idArgs.safeParse({ id: l.text }).data ?? null,
    async run(env, args: z.output<typeof idArgs>) {
      const d = await customerDossier(env.db, env.tenantId, args.id, env.timezone);
      if (!d) return "That customer wasn't found.";
      for (const [id, v] of d.known) env.known.set(id, v);
      return d.text;
    },
  },
  leads: {
    guide: "leads: leads by outcome. only = open, won, lost or any; days = created in the last N days (or null for any time).",
    minRole: "viewer",
    args: (l) => leadArgs.safeParse({ only: l.only === "unread" ? "any" : l.only, days: l.days > 0 ? l.days : null }).data ?? null,
    async run(env, args: z.output<typeof leadArgs>) {
      let q = env.db.from("leads")
        .select("id, title, service, value_cents, source, created_at, closed_at, updated_at, stage:pipeline_stages!inner(name, kind), contact:contacts(id, name)")
        .eq("tenant_id", env.tenantId).order("created_at", { ascending: false }).limit(40);
      if (args.only !== "any") q = q.eq("stage.kind", args.only);
      if (args.days) q = q.gte("created_at", new Date((env.now ?? Date.now()) - args.days * DAY).toISOString());
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return (data ?? []).map((l) => {
        const s = l.stage as unknown as { name: string; kind: string } | null;
        return `- ${ref(env.known, "lead", l.id as string, String(l.title))} "${l.title}"${l.service ? ` for ${l.service}` : ""}${money(l.value_cents)}; stage ${s ? `${s.name} (${s.kind})` : "?"}; source ${l.source}; created ${when(l.created_at as string, env.timezone)}; last change ${when(l.updated_at as string, env.timezone)}${customerRef(env, contactOf(l))}`;
      }).join("\n") || "No leads match.";
    },
  },
  appointments: {
    guide: "appointments: appointments between now and N days from now (negative days = the past N days). days between -90 and 90.",
    minRole: "viewer",
    args: (l) => apptArgs.safeParse({ days: l.days }).data ?? null,
    async run(env, args: z.output<typeof apptArgs>) {
      const now = env.now ?? Date.now();
      const a = new Date(now + Math.min(0, args.days) * DAY).toISOString();
      const b = new Date(now + Math.max(0, args.days) * DAY).toISOString();
      const { data, error } = await env.db.from("appointments").select("id, service_name, starts_at, status, contact:contacts(id, name)")
        .eq("tenant_id", env.tenantId).gte("starts_at", a).lte("starts_at", b).order("starts_at").limit(60);
      if (error) throw new Error(error.message);
      return (data ?? []).map((x) =>
        `- ${ref(env.known, "appointment", x.id as string, String(x.service_name))} ${x.service_name}, ${when(x.starts_at as string, env.timezone)}, ${x.status}${customerRef(env, contactOf(x))}`,
      ).join("\n") || "No appointments in that range.";
    },
  },
  conversations: {
    guide: "conversations: recent text conversations. only = unread for ones with unread texts, otherwise any.",
    minRole: "staff",
    args: (l) => convArgs.safeParse({ unreadOnly: l.only === "unread" }).data ?? null,
    async run(env, args: z.output<typeof convArgs>) {
      let q = env.db.from("conversations").select("id, phone, last_message_at, last_message_preview, unread_count, contact:contacts(id, name)")
        .eq("tenant_id", env.tenantId).order("last_message_at", { ascending: false }).limit(25);
      if (args.unreadOnly) q = q.gt("unread_count", 0);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return (data ?? []).map((v) => {
        const c = contactOf(v);
        const label = c?.name ?? formatPhone(v.phone as string);
        return `- ${ref(env.known, "conversation", v.id as string, label)} with ${c ? `${ref(env.known, "contact", c.id, c.name)} ${name(c.name)}` : formatPhone(v.phone as string)}; last message ${when(v.last_message_at as string, env.timezone)}${Number(v.unread_count) ? `; ${v.unread_count} unread` : ""}; last text: ${untrusted("text_message", (v.last_message_preview as string) ?? "")}`;
      }).join("\n") || "No conversations match.";
    },
  },
  overdue_tasks: {
    guide: "overdue_tasks: open follow-up tasks that are past due.",
    minRole: "viewer",
    args: () => noArgs.parse({}),
    async run(env) {
      const { data, error } = await env.db.from("tasks").select("id, title, due_at, contact:contacts(id, name)")
        .eq("tenant_id", env.tenantId).is("done_at", null).lt("due_at", new Date(env.now ?? Date.now()).toISOString())
        .order("due_at").limit(40);
      if (error) throw new Error(error.message);
      return (data ?? []).map((t) =>
        `- ${ref(env.known, "task", t.id as string, String(t.title))} ${t.title}; due ${when(t.due_at as string, env.timezone)}${customerRef(env, contactOf(t))}`,
      ).join("\n") || "No overdue tasks.";
    },
  },
  metrics: {
    guide: "metrics: the business's numbers (leads, won, bookings, texts, website visits) for the last 7, 30 or 90 days, with the period before. days = 7, 30 or 90.",
    minRole: "admin",
    args: (l) => metricArgs.safeParse({ days: l.days }).data ?? null,
    async run(env, args: z.output<typeof metricArgs>) {
      const to = new Date(env.now ?? Date.now());
      const from = new Date(to.getTime() - args.days * DAY);
      const before = new Date(from.getTime() - args.days * DAY);
      const call = (a: Date, b: Date) => env.db.rpc("business_metrics", { p_tenant: env.tenantId, p_from: a.toISOString(), p_to: b.toISOString() });
      const [cur, prev] = await Promise.all([call(from, to), call(before, from)]);
      if (cur.error || prev.error) throw new Error((cur.error ?? prev.error)!.message);
      return `Last ${args.days} days: ${JSON.stringify(cur.data)}\nThe ${args.days} days before: ${JSON.stringify(prev.data)}`;
    },
  },
};

/** The tools this member may use, for the prompt. */
export function toolsFor(role: MemberRole): ReadToolName[] {
  return READ_TOOL_NAMES.filter((t) => roleAtLeast(role, READ_TOOLS[t].minRole));
}

export function toolGuide(role: MemberRole) {
  return toolsFor(role).map((t) => `- ${READ_TOOLS[t].guide}`).join("\n");
}

export const MAX_LOOKUPS = 3;

/**
 * Runs up to MAX_LOOKUPS lookups. A lookup this member may not use, or whose arguments don't
 * fit, is answered with a short refusal instead of data. A failing lookup never fails the
 * whole question.
 */
export async function runLookups(env: ToolEnv, lookups: Lookup[]) {
  const results = await Promise.all(
    lookups.slice(0, MAX_LOOKUPS).map(async (l, i) => {
      const def = READ_TOOLS[l.tool];
      const head = `### Lookup ${i + 1}: ${l.tool}`;
      if (!def || !roleAtLeast(env.role, def.minRole)) return `${head}\nNot available to this person.`;
      const args = def.args(l);
      if (args == null) return `${head}\nThe lookup's details didn't fit; nothing was looked up.`;
      try {
        return `${head}\n${await def.run(env, args as never)}`;
      } catch (e) {
        console.error("ai: lookup failed", l.tool, e instanceof Error ? e.message : e);
        return `${head}\nThis lookup failed.`;
      }
    }),
  );
  return results.join("\n\n");
}
