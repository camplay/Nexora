import "server-only";
import { roleAtLeast } from "@/server/auth/roles";
import type { TenantContext } from "@/server/auth/tenant";
import { createUserClient } from "@/server/db/server";
import { proposeAction, type ProposeResult } from "@/server/ai/actions/execute";
import { businessFacts, nowIn, when } from "@/server/ai/context/business";
import { businessSnapshot, conversationTranscript, customerDossier, name, ref, type KnownRecords } from "@/server/ai/context/records";
import { runLookups, toolGuide, type Lookup } from "@/server/ai/tools/read-tools";
import type { AskFocus } from "@/lib/ask-focus";
import { runAi } from "@/server/ai/gateway";
import {
  SALES_ACTIONS, assistantActionsFor, assistantContent, assistantFirstSchema, assistantSchema, assistantSystem, replySchema, replySystem, salesSchema, salesSystem,
} from "@/server/ai/prompts/business-ai";
import { toProposal, type Proposal } from "@/server/ai/prompts/proposals";
import type { RunnableAction } from "@/lib/ai-actions";
import { checkOutboundText } from "@/lib/ai-actions";

/**
 * The AI assistant and the lead and conversation helpers. All run as the signed-in member:
 * their own Supabase session reads the data (so RLS limits AI to what they can see), and
 * the gateway charges the business's credits.
 */

const user = (ctx: TenantContext) => ({ kind: "user" as const, ctx });

export type ChatLink = { label: string; href: string };
export type ThreadRow = { id: string; title: string; updated_at: string };
export type ChatMessage = { id: string; role: "user" | "assistant"; body: string; links: ChatLink[]; action_ids: string[]; credit_units: number; created_at: string };

export const HREF: Record<string, (slug: string, id: string) => string> = {
  contact: (s, id) => `/app/${s}/contacts/${id}`,
  lead: (s) => `/app/${s}/leads`,
  appointment: (s) => `/app/${s}/appointments`,
  conversation: (s, id) => `/app/${s}/conversations?c=${id}`,
  task: (s) => `/app/${s}/leads`,
};

function linksFor(slug: string, known: KnownRecords, wanted: { id: string; label: string }[]): ChatLink[] {
  const out: ChatLink[] = [];
  const seen = new Set<string>();
  for (const w of wanted) {
    const k = known.get(w.id);
    if (!k) continue;
    const href = HREF[k.kind](slug, w.id);
    if (seen.has(href + w.label)) continue;
    seen.add(href + w.label);
    out.push({ label: (w.label || k.label).slice(0, 80), href });
  }
  return out;
}

/** Saves the actions an answer suggested. Bad or unknown ones are dropped, never guessed. */
export async function proposeAll(
  ctx: TenantContext,
  proposals: Proposal[],
  opts: { known: KnownRecords; allowed: readonly RunnableAction[]; stageIds?: Set<string>; usageId: string; services?: Map<string, string>; timeZone?: string },
) {
  const results: ProposeResult[] = [];
  if (!roleAtLeast(ctx.role, "staff") || !ctx.canWrite) return results;
  for (const [i, p] of proposals.entries()) {
    const input = toProposal(p, { ...opts, key: `${opts.usageId}:${i}` });
    if (!input) continue;
    try {
      results.push(await proposeAction(user(ctx), input));
    } catch (e) {
      console.error("ai: proposal dropped", p.type, e instanceof Error ? e.message : e);
    }
  }
  return results;
}

// ---------------------------------------------------------------- switches

/** Which automatic AI features are on (they are off until switched on). */
export async function getFeatureSwitches(tenantId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("ai_settings").select("background").eq("tenant_id", tenantId).maybeSingle();
  const f = (data?.background ?? {}) as Record<string, unknown>;
  return { lead_response: f.lead_response === true, reply_draft: f.reply_draft === true, insights: f.insights === true, briefing: f.briefing === true };
}

export async function setFeature(tenantId: string, feature: string, enabled: boolean) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("ai_set_background", { p_tenant: tenantId, p_feature: feature, p_enabled: enabled });
  if (error) throw new Error(error.message.includes("not authorized") ? "Only owners and admins can change this." : error.message);
}

// ---------------------------------------------------------------- chats

export async function listThreads(tenantId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("ai_threads").select("id, title, updated_at").eq("tenant_id", tenantId)
    .order("updated_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as ThreadRow[];
}

export async function listChatMessages(tenantId: string, threadId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("ai_messages").select("id, role, body, links, action_ids, credit_units, created_at")
    .eq("tenant_id", tenantId).eq("thread_id", threadId).order("created_at").limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []).map((m) => ({ ...m, credit_units: Number(m.credit_units ?? 0) })) as ChatMessage[];
}

export async function deleteThread(tenantId: string, threadId: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("ai_threads").delete().eq("tenant_id", tenantId).eq("id", threadId);
  if (error) throw new Error(error.message);
}

/**
 * The record the person is looking at, as an extra context section. Read with their own
 * client, so a record they can't see adds nothing. Conversations are for staff and up.
 */
async function focusSection(
  supabase: Awaited<ReturnType<typeof createUserClient>>,
  ctx: TenantContext,
  focus: AskFocus | null,
  known: KnownRecords,
) {
  if (!focus) return "";
  const tz = ctx.tenant.timezone;
  const tenantId = ctx.tenant.id;
  const merge = (k: KnownRecords) => { for (const [id, v] of k) known.set(id, v); };
  if (focus.kind === "contact") {
    const d = await customerDossier(supabase, tenantId, focus.id, tz);
    if (!d) return "";
    merge(d.known);
    return `## On screen now: this customer\n${d.text}`;
  }
  if (focus.kind === "conversation") {
    if (!roleAtLeast(ctx.role, "staff")) return "";
    const c = await conversationTranscript(supabase, tenantId, focus.id, tz);
    if (!c) return "";
    known.set(focus.id, { kind: "conversation", label: "This conversation" });
    let extra = "";
    if (c.contactId) {
      const d = await customerDossier(supabase, tenantId, c.contactId, tz);
      if (d) { merge(d.known); extra = `\n\n${d.text}`; }
    }
    return `## On screen now: this text conversation [conversation:${focus.id}]\n${c.text}${extra}`;
  }
  const { data: a } = await supabase.from("appointments")
    .select("id, service_name, starts_at, ends_at, status, contact:contacts(id, name)")
    .eq("tenant_id", tenantId).eq("id", focus.id).maybeSingle();
  if (!a) return "";
  const c = a.contact as unknown as { id: string; name: string } | null;
  const lines = [
    `## On screen now: this appointment ${ref(known, "appointment", a.id as string, String(a.service_name))}`,
    `${a.service_name}, ${when(a.starts_at as string, tz)} to ${when(a.ends_at as string, tz)}, ${a.status}`,
    c ? `Customer: ${ref(known, "contact", c.id, c.name)} ${name(c.name)}` : "",
  ].filter(Boolean);
  if (c) {
    const d = await customerDossier(supabase, tenantId, c.id, tz);
    if (d) { merge(d.known); lines.push("", d.text); }
  }
  return lines.join("\n");
}

export type AskResult = { threadId: string; answer: string; links: ChatLink[]; actions: { id: string; summary: string; status: string }[]; credits: number };

/**
 * Asks the assistant a question in a chat (a new one if threadId is null). The question is
 * saved first, so it stays even if AI can't answer. If the record on screen is passed, it is
 * added as context. The first pass may ask for up to 3 read lookups (run as this person, so
 * RLS applies); the answer then comes from a second, separately charged pass.
 */
export async function askAssistant(ctx: TenantContext, threadId: string | null, question: string, clickId: string, focus: AskFocus | null = null): Promise<AskResult> {
  const supabase = await createUserClient();
  const tenantId = ctx.tenant.id;
  let thread = threadId;
  if (!thread) {
    const { data, error } = await supabase.from("ai_threads").insert({ tenant_id: tenantId, title: question.slice(0, 80) }).select("id").single();
    if (error) throw new Error(error.message);
    thread = data.id as string;
  }
  const history = (await listChatMessages(tenantId, thread)).slice(-6);
  const { error: qErr } = await supabase.from("ai_messages").insert({ tenant_id: tenantId, thread_id: thread, role: "user", body: question });
  if (qErr) throw new Error(qErr.message.includes("row-level security") ? "That chat wasn't found." : qErr.message);

  const canAct = roleAtLeast(ctx.role, "staff") && ctx.canWrite;
  const allowed = assistantActionsFor(roleAtLeast(ctx.role, "admin"));
  const [facts, snap, { data: serviceRows }] = await Promise.all([
    businessFacts(supabase, tenantId),
    businessSnapshot(supabase, tenantId, ctx.tenant.timezone, question, { conversations: roleAtLeast(ctx.role, "staff") }),
    supabase.from("services").select("id, name, duration_min").eq("tenant_id", tenantId).eq("is_bookable", true).order("position").limit(30),
  ]);
  const known = snap.known;
  const services = new Map((serviceRows ?? []).map((sv) => [sv.id as string, String(sv.name)]));
  const onScreen = await focusSection(supabase, ctx, focus, known);
  const servicesText = canAct && services.size
    ? `\n\n## Bookable services (for appointment.book)\n${(serviceRows ?? []).map((sv) => `- [service:${sv.id}] ${sv.name} (${sv.duration_min} min)`).join("\n")}`
    : "";
  const context = `${onScreen ? `${onScreen}\n\n` : ""}${snap.text}${servicesText}`;
  const base = { facts: facts.text, now: nowIn(ctx.tenant.timezone), context, history, question };

  const first = await runAi(user(ctx), "assistant", {
    system: assistantSystem(facts.name, canAct, toolGuide(ctx.role), allowed),
    content: assistantContent(base),
    schema: assistantFirstSchema,
    idempotencyKey: `assistant:${clickId}`,
  });
  let r: { data: { answer: string; links: { id: string; label: string }[]; actions: Proposal[] }; usageId: string; creditUnits: number } = first;
  let credits = first.creditUnits;
  const lookups: Lookup[] = first.data.lookups ?? [];
  if (lookups.length > 0) {
    const results = await runLookups({ db: supabase, tenantId, timezone: ctx.tenant.timezone, role: ctx.role, known }, lookups);
    const second = await runAi(user(ctx), "assistant", {
      system: assistantSystem(facts.name, canAct, undefined, allowed),
      content: assistantContent({ ...base, lookups: results }),
      schema: assistantSchema,
      idempotencyKey: `assistant:${clickId}:2`,
    });
    r = second;
    credits += second.creditUnits;
  }

  const stageIds = new Set<string>();
  const { data: stages } = await supabase.from("pipeline_stages").select("id").eq("tenant_id", tenantId);
  for (const s of stages ?? []) stageIds.add(s.id as string);
  const proposed = canAct
    ? await proposeAll(ctx, r.data.actions, { known, allowed, stageIds, usageId: r.usageId, services, timeZone: ctx.tenant.timezone })
    : [];
  const answer = r.data.answer.trim() || "I couldn't find an answer in your data.";
  const links = linksFor(ctx.tenant.slug, known, r.data.links);
  const actionIds = proposed.flatMap((p) => (p.id ? [p.id] : []));
  const { error: aErr } = await supabase.from("ai_messages").insert({
    tenant_id: tenantId,
    thread_id: thread,
    role: "assistant",
    body: answer,
    links,
    action_ids: actionIds,
    credit_units: credits,
  });
  if (aErr) throw new Error(aErr.message);
  await supabase.from("ai_threads").update({ updated_at: new Date().toISOString() }).eq("tenant_id", tenantId).eq("id", thread);
  const byId = await actionsById(tenantId, actionIds);
  return {
    threadId: thread,
    answer,
    links,
    actions: actionIds.flatMap((id) => { const a = byId.get(id); return a ? [{ id, summary: a.summary, status: a.status }] : []; }),
    credits,
  };
}

/** The actions behind a chat's answers, for showing their status next to them. */
export async function actionsById(tenantId: string, ids: string[]) {
  if (!ids.length) return new Map<string, { status: string; summary: string; mode: string }>();
  const supabase = await createUserClient();
  const { data } = await supabase.from("ai_actions").select("id, status, summary, mode").eq("tenant_id", tenantId).in("id", ids.slice(0, 200));
  return new Map((data ?? []).map((a) => [a.id as string, { status: a.status as string, summary: a.summary as string, mode: a.mode as string }]));
}

// ---------------------------------------------------------------- next step for a customer

export type NextStep = { summary: string; nextStep: string; message: string; proposed: number; credits: number };

export async function suggestNextStep(ctx: TenantContext, contactId: string, clickId: string): Promise<NextStep> {
  const supabase = await createUserClient();
  const [facts, dossier] = await Promise.all([
    businessFacts(supabase, ctx.tenant.id),
    customerDossier(supabase, ctx.tenant.id, contactId, ctx.tenant.timezone),
  ]);
  if (!dossier) throw new Error("That customer wasn't found.");
  const r = await runAi(user(ctx), "sales_assist", {
    system: salesSystem(facts.name),
    content: `<business>\n${facts.text}\n</business>\n\nNow: ${nowIn(ctx.tenant.timezone)}\n\n<context>\n${dossier.text}\n</context>`,
    schema: salesSchema,
    idempotencyKey: `sales:${clickId}`,
  });
  const proposed = await proposeAll(ctx, r.data.actions, { known: dossier.known, allowed: SALES_ACTIONS, stageIds: dossier.stageIds, usageId: r.usageId });
  return {
    summary: r.data.summary,
    nextStep: r.data.nextStep,
    message: r.data.message,
    proposed: proposed.filter((p) => p.id).length,
    credits: r.creditUnits,
  };
}

// ---------------------------------------------------------------- reply drafts

export type ReplyDraft = { reply: string; warnings: string[]; needsPerson: boolean; credits: number };

export async function draftTextReply(ctx: TenantContext, conversationId: string, clickId: string): Promise<ReplyDraft> {
  const supabase = await createUserClient();
  const [facts, convo, { data: domains }] = await Promise.all([
    businessFacts(supabase, ctx.tenant.id),
    conversationTranscript(supabase, ctx.tenant.id, conversationId, ctx.tenant.timezone),
    supabase.from("domains").select("hostname").eq("tenant_id", ctx.tenant.id),
  ]);
  if (!convo) throw new Error("That conversation wasn't found.");
  const r = await runAi(user(ctx), "reply_draft", {
    system: replySystem(facts.name),
    content: `<business>\n${facts.text}\n</business>\n\nNow: ${nowIn(ctx.tenant.timezone)}\n\n<context>\n${convo.text}\n</context>\n\nWrite the next reply from the business.`,
    schema: replySchema,
    idempotencyKey: `reply:${clickId}`,
  });
  const warnings = checkOutboundText(r.data.reply, {
    hosts: (domains ?? []).map((d) => d.hostname as string),
    phones: [facts.phone, convo.phone].filter((p): p is string => !!p),
    emails: [],
  });
  return { reply: r.data.reply, warnings, needsPerson: r.data.needsPerson, credits: r.creditUnits };
}
