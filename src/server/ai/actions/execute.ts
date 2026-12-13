import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/env";
import {
  ACTION_PARAMS, bookingTimeProblem, checkOutboundText, isRunnable, type ActionParams, type RunnableAction,
} from "@/lib/ai-actions";
import { positionBetween } from "@/lib/crm";
import type { TenantContext } from "@/server/auth/tenant";
import { createServiceRoleClient } from "@/server/db/admin";
import { createUserClient } from "@/server/db/server";
import { sendSms } from "@/server/integrations/twilio";
import { crmError } from "@/server/services/crm";
import type { AiCaller } from "../gateway";

/**
 * Turning AI proposals into real changes (migration 20261209030000_ai_actions.sql).
 *
 * AI never writes business data itself. proposeAction() records what it wants to do; the
 * database decides the mode. Running an action is claim (every check repeated in the
 * database), then the handler below makes the change, then finish (which also writes the
 * "AI" entry on the contact's timeline).
 *
 * Approved actions run as the approver, through their own Supabase session, so RLS limits
 * them to what that person may do. Autonomous actions have no person and run with the
 * service role; every query below is scoped to the action's tenant.
 */

export type ActionExecutor = { kind: "user"; ctx: TenantContext } | { kind: "system" };
export type RunResult = { ok: true } | { ok: false; reason: string; error?: string };

type HandlerInput<K extends RunnableAction> = {
  db: SupabaseClient;
  tenantId: string;
  params: ActionParams<K>;
  autonomous: boolean;
  approvedBy: string | null;
};
type Handler<K extends RunnableAction> = (h: HandlerInput<K>) => Promise<Record<string, unknown>>;

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(crmError(error.message));
}

async function contactInTenant(db: SupabaseClient, tenantId: string, contactId: string) {
  const { data, error } = await db.from("contacts").select("id, tags").eq("tenant_id", tenantId).eq("id", contactId).maybeSingle();
  fail(error);
  if (!data) throw new Error("That contact wasn't found.");
  return data as { id: string; tags: string[] };
}

async function topOfStage(db: SupabaseClient, tenantId: string, stageId: string) {
  const { data } = await db.from("leads").select("position").eq("tenant_id", tenantId).eq("stage_id", stageId).order("position").limit(1);
  return positionBetween(null, (data?.[0]?.position as number | undefined) ?? null);
}

const SMS_BLOCKED: Record<string, string> = {
  "texting not set up": "Texting isn't switched on for this business.",
  "opted out": "The customer replied STOP.",
  "no consent": "The customer hasn't agreed to texts.",
  "monthly limit reached": "This month's texting limit is reached.",
  "too many texts to this number": "Too many texts to this number in the last hour.",
  "business not active": "The account is paused.",
};

const bookAppointment: Handler<"appointment.book"> = async ({ db, tenantId, params, approvedBy }) => {
  await contactInTenant(db, tenantId, params.contactId);
  const problem = bookingTimeProblem(params.startsAt);
  if (problem) throw new Error(problem);
  const { data: service } = await db.from("services").select("id, name, duration_min")
    .eq("tenant_id", tenantId).eq("id", params.serviceId).maybeSingle();
  if (!service) throw new Error("That service wasn't found.");
  const starts = new Date(params.startsAt);
  const ends = new Date(starts.getTime() + Number(service.duration_min) * 60_000);
  const { data: leads } = await db.from("leads").select("id").eq("tenant_id", tenantId).eq("contact_id", params.contactId)
    .is("closed_at", null).order("created_at", { ascending: false }).limit(1);
  const { data, error } = await db.from("appointments").insert({
    tenant_id: tenantId, contact_id: params.contactId, lead_id: leads?.[0]?.id ?? null, service_id: service.id,
    service_name: service.name, starts_at: starts.toISOString(), ends_at: ends.toISOString(), notes: params.notes ?? null,
    assigned_to: approvedBy,
  }).select("id").single();
  if (error?.message.includes("appointments_no_overlap")) throw new Error("That time overlaps another appointment. Pick another time.");
  fail(error);
  const { data: t } = await db.from("tenants").select("timezone").eq("id", tenantId).maybeSingle();
  const when = new Intl.DateTimeFormat("en-US", { timeZone: (t?.timezone as string | undefined) ?? "America/Boise", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(starts);
  return { appointment_id: data.id, contact_id: params.contactId, activity_body: `Appointment booked: ${service.name}, ${when}` };
};

// Saved switched off. Nothing runs until a person reviews it and turns it on.
const draftAutomation: Handler<"automation.draft"> = async ({ db, tenantId, params }) => {
  const { data, error } = await db.from("automations")
    .insert({ tenant_id: tenantId, name: params.name, trigger: params.trigger, filter: {}, steps: params.steps, enabled: false })
    .select("id").single();
  fail(error);
  return { automation_id: data.id };
};

const HANDLERS: { [K in RunnableAction]: Handler<K> } = {
  // A draft changes nothing; it is kept on the action for a person to use.
  "reply.draft": async ({ params }) => ({ draft: params.body, contact_id: params.contactId ?? null }),

  "task.create": async ({ db, tenantId, params }) => {
    if (params.contactId) await contactInTenant(db, tenantId, params.contactId);
    const { data, error } = await db
      .from("tasks")
      .insert({ tenant_id: tenantId, title: params.title, due_at: params.dueAt ?? null, contact_id: params.contactId ?? null, lead_id: params.leadId ?? null })
      .select("id")
      .single();
    fail(error);
    return { task_id: data.id, contact_id: params.contactId ?? null, activity_body: `Task added: ${params.title}` };
  },

  "lead.create": async ({ db, tenantId, params }) => {
    await contactInTenant(db, tenantId, params.contactId);
    const { data: pipeline } = await db.from("pipelines").select("id").eq("tenant_id", tenantId).eq("is_default", true).maybeSingle();
    if (!pipeline) throw new Error("Set up your pipeline stages first.");
    const { data: stages } = await db
      .from("pipeline_stages")
      .select("id, kind")
      .eq("tenant_id", tenantId)
      .eq("pipeline_id", pipeline.id)
      .order("position")
      .order("created_at");
    const stage = (stages ?? []).find((s) => s.kind === "open") ?? stages?.[0];
    if (!stage) throw new Error("Set up your pipeline stages first.");
    const { data, error } = await db
      .from("leads")
      .insert({
        tenant_id: tenantId,
        contact_id: params.contactId,
        pipeline_id: pipeline.id,
        stage_id: stage.id,
        title: params.title,
        service: params.service ?? null,
        position: await topOfStage(db, tenantId, stage.id),
      })
      .select("id")
      .single();
    fail(error);
    return { lead_id: data.id };
  },

  // The note itself is the AI entry on the timeline (see ai_finish_action).
  "contact.note": async ({ db, tenantId, params }) => {
    await contactInTenant(db, tenantId, params.contactId);
    return { activity_body: params.body };
  },

  "contact.tag": async ({ db, tenantId, params }) => {
    const c = await contactInTenant(db, tenantId, params.contactId);
    const tags = [...new Set([...(c.tags ?? []), ...params.tags])].slice(0, 20);
    const { error } = await db.from("contacts").update({ tags }).eq("tenant_id", tenantId).eq("id", c.id);
    fail(error);
    return { tags, activity_body: `Tagged: ${params.tags.join(", ")}` };
  },

  "contact.update": async ({ db, tenantId, params }) => {
    await contactInTenant(db, tenantId, params.contactId);
    const patch: Record<string, string | null> = {};
    if (params.name !== undefined) patch.name = params.name;
    if (params.email !== undefined) patch.email = params.email;
    if (params.phone !== undefined) patch.phone = params.phone;
    if (params.address !== undefined) patch.address = params.address || null;
    const { error } = await db.from("contacts").update(patch).eq("tenant_id", tenantId).eq("id", params.contactId);
    fail(error);
    return { changed: Object.keys(patch) };
  },

  "lead.move": async ({ db, tenantId, params }) => {
    const { data: lead } = await db.from("leads").select("id, pipeline_id").eq("tenant_id", tenantId).eq("id", params.leadId).maybeSingle();
    if (!lead) throw new Error("That lead wasn't found.");
    const { data: stage } = await db
      .from("pipeline_stages")
      .select("id, pipeline_id")
      .eq("tenant_id", tenantId)
      .eq("id", params.stageId)
      .maybeSingle();
    if (!stage || stage.pipeline_id !== lead.pipeline_id) throw new Error("That stage wasn't found.");
    const { error } = await db
      .from("leads")
      .update({ stage_id: stage.id, position: await topOfStage(db, tenantId, stage.id) })
      .eq("tenant_id", tenantId)
      .eq("id", lead.id);
    fail(error);
    return { lead_id: lead.id };
  },

  "sms.send": async ({ db, tenantId, params, autonomous, approvedBy }) => {
    const { data: conv } = await db
      .from("conversations")
      .select("id, phone, contact_id")
      .eq("tenant_id", tenantId)
      .eq("id", params.conversationId)
      .maybeSingle();
    if (!conv) throw new Error("That conversation wasn't found.");
    const r = await sendSms({ tenantId, to: conv.phone, body: params.body, kind: autonomous ? "auto_reply" : "manual", sentBy: approvedBy });
    if (r.status === "blocked") throw new Error(SMS_BLOCKED[r.reason ?? ""] ?? "The text couldn't be sent.");
    if (r.status === "failed") throw new Error("Twilio didn't accept the text.");
    return { message_id: r.messageId, status: r.status, contact_id: conv.contact_id, activity_body: `Text sent: ${params.body}` };
  },
  "appointment.book": bookAppointment,
  "automation.draft": draftAutomation,
};

async function clientFor(executor: ActionExecutor | AiCaller): Promise<SupabaseClient> {
  return executor.kind === "user" ? createUserClient() : createServiceRoleClient();
}

/** Claims an approved action and runs it. Safe to call twice: the second claim is refused. */
export async function executeAction(actionId: string, executor: ActionExecutor): Promise<RunResult> {
  const db = await clientFor(executor);
  const { data, error } = await db.rpc("ai_claim_action", { p_action: actionId });
  if (error) throw new Error(error.message.includes("not authorized") ? "You can't run this action." : error.message);
  const claim = data as { ok: boolean; reason?: string; action?: { id: string; tenant_id: string; action_type: string; params: unknown; approved_by: string | null; autonomous: boolean } };
  if (!claim.ok || !claim.action) return { ok: false, reason: claim.reason ?? "refused" };
  const a = claim.action;

  const finish = async (ok: boolean, result: Record<string, unknown> | null, message?: string) => {
    const { error: e } = await db.rpc("ai_finish_action", { p_action: a.id, p_ok: ok, p_result: result, p_error: message ?? null });
    if (e) console.error("ai: finish action failed", a.id, e.message);
  };

  if (!isRunnable(a.action_type)) {
    await finish(false, null, "This action isn't available yet.");
    return { ok: false, reason: "not_available" };
  }
  const type = a.action_type;
  const parsed = ACTION_PARAMS[type].safeParse(a.params);
  if (!parsed.success) {
    await finish(false, null, "The action's details weren't valid.");
    return { ok: false, reason: "invalid", error: "The action's details weren't valid." };
  }
  try {
    const handler = HANDLERS[type] as Handler<typeof type>;
    // Autonomous work has no person behind it, so it never uses a member's session.
    const handlerDb = a.autonomous ? createServiceRoleClient() : db;
    const result = await handler({ db: handlerDb, tenantId: a.tenant_id, params: parsed.data as never, autonomous: a.autonomous, approvedBy: a.approved_by });
    await finish(true, result);
    return { ok: true };
  } catch (e) {
    const message = e instanceof Error ? e.message.slice(0, 400) : "Something went wrong.";
    await finish(false, null, message);
    return { ok: false, reason: "failed", error: message };
  }
}

// ---------------------------------------------------------------- propose

export type ProposeInput = {
  type: string;
  params: Record<string, unknown>;
  summary: string;
  contactId?: string | null;
  leadId?: string | null;
  usageId?: string | null;
  idempotencyKey?: string;
};
export type ProposeResult = {
  id: string | null;
  mode: "off" | "advisory" | "approval" | "autonomous";
  status: string | null;
  /** Why a person must check it, when the outgoing-message checks failed. */
  review: string[];
  ran?: RunResult;
};

/** Hosts, phones and emails a message from this business may mention. */
async function outboundAllowlist(tenantId: string, recipientPhone: string | null) {
  const db = createServiceRoleClient();
  const [{ data: domains }, { data: account }] = await Promise.all([
    db.from("domains").select("hostname").eq("tenant_id", tenantId),
    db.from("messaging_accounts").select("phone_number").eq("tenant_id", tenantId).maybeSingle(),
  ]);
  const hosts = (domains ?? []).map((d) => d.hostname as string);
  try {
    hosts.push(new URL(publicEnv.NEXT_PUBLIC_SITE_URL).hostname);
  } catch {
    // no platform host configured
  }
  const phones = [account?.phone_number as string | undefined, recipientPhone ?? undefined].filter((p): p is string => !!p);
  return { hosts, phones, emails: [] as string[] };
}

/**
 * Checks that only apply when AI acts without a person: a text must answer a conversation
 * the customer started, at most 3 AI texts a day per customer, and pass the content checks.
 * Any problem means a person approves it first.
 */
async function reviewReasons(tenantId: string, type: RunnableAction, params: Record<string, unknown>): Promise<string[]> {
  if (type !== "sms.send") return [];
  const db = createServiceRoleClient();
  const { data: conv } = await db
    .from("conversations")
    .select("id, phone")
    .eq("tenant_id", tenantId)
    .eq("id", String(params.conversationId))
    .maybeSingle();
  if (!conv) return ["The conversation wasn't found."];
  const reasons: string[] = [];
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [{ count: inbound }, { count: aiToday }] = await Promise.all([
    db.from("messages").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("conversation_id", conv.id).eq("direction", "inbound"),
    db.from("messages").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("conversation_id", conv.id)
      .eq("kind", "auto_reply").gte("created_at", since),
  ]);
  if (!inbound) reasons.push("The customer hasn't texted you first.");
  if ((aiToday ?? 0) >= 3) reasons.push("AI already texted this customer 3 times today.");
  reasons.push(...checkOutboundText(String(params.body ?? ""), await outboundAllowlist(tenantId, conv.phone as string)));
  return reasons;
}

/**
 * Records an action AI wants to take. The database decides the mode from the business's
 * settings. Autonomous actions run straight away (as the system); the rest wait for a person.
 */
export async function proposeAction(caller: AiCaller, input: ProposeInput): Promise<ProposeResult> {
  const tenantId = caller.kind === "user" ? caller.ctx.tenant.id : caller.tenantId;
  if (!isRunnable(input.type)) throw new Error(`AI proposed an unknown action: ${input.type}`);
  const parsed = ACTION_PARAMS[input.type].safeParse(input.params);
  if (!parsed.success) throw new Error("AI proposed an action with invalid details.");
  const params = parsed.data as Record<string, unknown>;
  const review = await reviewReasons(tenantId, input.type, params);

  const db = await clientFor(caller);
  const { data, error } = await db.rpc("ai_propose_action", {
    p_tenant: tenantId,
    p_type: input.type,
    p_params: params,
    p_summary: input.summary.slice(0, 500),
    p_contact: input.contactId ?? (typeof params.contactId === "string" ? params.contactId : null),
    p_lead: input.leadId ?? (typeof params.leadId === "string" ? params.leadId : null),
    p_usage: input.usageId ?? null,
    p_trigger_type: caller.kind === "system" ? caller.trigger.type : null,
    p_trigger_id: caller.kind === "system" ? caller.trigger.id : null,
    p_idempotency_key: input.idempotencyKey ?? null,
    p_force_approval: review.length > 0,
  });
  if (error) throw new Error(error.message);
  const r = data as { id: string | null; mode: ProposeResult["mode"]; status: string | null; duplicate?: boolean };
  const out: ProposeResult = { id: r.id, mode: r.mode, status: r.status, review };
  if (r.id && r.status === "approved" && r.mode === "autonomous" && !r.duplicate) {
    out.ran = await executeAction(r.id, { kind: "system" });
  }
  return out;
}
