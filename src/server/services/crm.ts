import "server-only";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";
import { ACTIVITY_TYPES_BY_FILTER, isBefore, mergeTimeline, type TimelineCursor, type TimelineFilter } from "@/lib/timeline";
import { cleanSearch, positionBetween, type ContactInput, type LeadInput, type NoteType, type StageKind } from "@/lib/crm";

/**
 * CRM data for the dashboard. Every query runs as the signed-in user, so RLS limits it to
 * the caller's own business. Callers also pass the tenant id resolved from the URL, and
 * every lookup by id is filtered by it too.
 */

export type ContactRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  source: string;
  tags: string[];
  created_at: string;
  updated_at: string;
};
export type StageRow = { id: string; pipeline_id: string; name: string; position: number; kind: StageKind };
export type PipelineRow = { id: string; name: string; is_default: boolean };
export type LeadRow = {
  id: string;
  contact_id: string;
  pipeline_id: string;
  stage_id: string;
  title: string;
  service: string | null;
  value_cents: number | null;
  source: string;
  source_page: string | null;
  assigned_to: string | null;
  position: number;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
};
export type BoardLead = LeadRow & { contact: { id: string; name: string; phone: string | null; email: string | null } | null };
export type ActivityRow = {
  id: string;
  lead_id: string | null;
  type: "note" | "call" | "email" | "sms" | "stage_change" | "form" | "created" | "appointment" | "ai";
  body: string | null;
  meta: Record<string, unknown>;
  actor_id: string | null;
  created_at: string;
  actor: { full_name: string | null; email: string } | null;
};
export type TaskRow = {
  id: string;
  contact_id: string | null;
  lead_id: string | null;
  title: string;
  due_at: string | null;
  assigned_to: string | null;
  done_at: string | null;
  created_at: string;
  contact: { id: string; name: string } | null;
};
export type Member = { id: string; name: string };

const CONTACT_COLUMNS = "id, name, email, phone, address, source, tags, created_at, updated_at";
const LEAD_COLUMNS =
  "id, contact_id, pipeline_id, stage_id, title, service, value_cents, source, source_page, assigned_to, position, closed_at, created_at, updated_at";
const TASK_COLUMNS = "id, contact_id, lead_id, title, due_at, assigned_to, done_at, created_at, contact:contacts(id, name)";

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(crmError(error.message));
}

export function crmError(message: string) {
  if (message.includes("contacts_tenant_email_key")) return "Another contact already has that email.";
  if (message.includes("contacts_tenant_phone_key")) return "Another contact already has that phone number.";
  if (message.includes("assignee is not a member")) return "That person isn't on your team.";
  if (message.includes("leads_stage_id_pipeline_id_fkey")) return "Move the leads out of this stage before deleting it.";
  if (message.includes("leads_stage_id") || message.includes("pipeline_stages")) return "That stage wasn't found.";
  return friendlyDbError(message);
}

// ---------------------------------------------------------------- contacts

export async function listContacts(
  tenantId: string,
  opts: { q?: string; tag?: string; source?: string; limit?: number; offset?: number } = {},
) {
  const supabase = await createUserClient();
  const limit = opts.limit ?? 200;
  const offset = opts.offset ?? 0;
  let query = supabase
    .from("contacts")
    .select(CONTACT_COLUMNS, { count: "exact" })
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  const q = contactSearchFilter(opts.q ?? "");
  if (q) query = query.or(q);
  if (opts.tag) query = query.contains("tags", [opts.tag]);
  if (opts.source) query = query.eq("source", opts.source);
  const { data, error, count } = await query;
  // A page past the end: PostgREST answers 416 (PGRST103). Show nothing; the page links back.
  if (error && (error as { code?: string }).code === "PGRST103") return { contacts: [] as ContactRow[], total: -1 };
  fail(error);
  return { contacts: (data ?? []) as ContactRow[], total: count ?? 0 };
}

/** PostgREST filter matching a name, email or phone, or null for an empty search. */
function contactSearchFilter(input: string) {
  const q = cleanSearch(input);
  if (!q) return null;
  const digits = q.replace(/\D/g, "");
  const ors = [`name.ilike.%${q}%`, `email.ilike.%${q}%`];
  if (digits.length >= 3) ors.push(`phone.like.%${digits}%`);
  return ors.join(",");
}

/** A few contacts for quick search (the ⌘K menu): no count, newest first. */
export async function searchContacts(tenantId: string, input: string, limit = 8) {
  const filter = contactSearchFilter(input);
  if (!filter) return [];
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("contacts")
    .select("id, name, email, phone")
    .eq("tenant_id", tenantId)
    .or(filter)
    .order("created_at", { ascending: false })
    .limit(limit);
  fail(error);
  return (data ?? []) as Pick<ContactRow, "id" | "name" | "email" | "phone">[];
}

/** Every tag in use, most used first. */
export async function listTags(tenantId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("contacts").select("tags").eq("tenant_id", tenantId).neq("tags", "{}").limit(2000);
  fail(error);
  const counts = new Map<string, number>();
  for (const row of data ?? []) for (const t of row.tags as string[]) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
}

export async function getContact(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("contacts").select(CONTACT_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  fail(error);
  return data as ContactRow | null;
}

export async function createContact(tenantId: string, input: ContactInput) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("contacts")
    .insert({ tenant_id: tenantId, ...input })
    .select("id")
    .single();
  fail(error);
  return data.id as string;
}

export async function updateContact(tenantId: string, id: string, input: ContactInput) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("contacts").update(input).eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That contact wasn't found, or you can't edit it.");
}

export async function deleteContact(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("contacts").delete().eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That contact wasn't found, or you can't delete it.");
}

// ---------------------------------------------------------------- pipeline

export async function getDefaultPipeline(tenantId: string) {
  const supabase = await createUserClient();
  const { data: pipeline, error } = await supabase
    .from("pipelines")
    .select("id, name, is_default")
    .eq("tenant_id", tenantId)
    .eq("is_default", true)
    .maybeSingle();
  fail(error);
  if (!pipeline) return null;
  const { data: stages, error: sErr } = await supabase
    .from("pipeline_stages")
    .select("id, pipeline_id, name, position, kind")
    .eq("tenant_id", tenantId)
    .eq("pipeline_id", pipeline.id)
    .order("position")
    .order("created_at");
  fail(sErr);
  return { pipeline: pipeline as PipelineRow, stages: (stages ?? []) as StageRow[] };
}

/** Leads on the board. Closed leads older than `closedDays` are left off to keep it fast. */
export async function listBoardLeads(tenantId: string, pipelineId: string, closedDays = 30) {
  const supabase = await createUserClient();
  const since = new Date(Date.now() - closedDays * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("leads")
    .select(`${LEAD_COLUMNS}, contact:contacts(id, name, phone, email)`)
    .eq("tenant_id", tenantId)
    .eq("pipeline_id", pipelineId)
    .or(`closed_at.is.null,closed_at.gte.${since}`)
    .order("position")
    .order("created_at", { ascending: false })
    .limit(1000);
  fail(error);
  return (data ?? []) as unknown as BoardLead[];
}

/** The latest website message for each lead, for showing on cards. */
export async function latestLeadMessages(tenantId: string, leadIds: string[]) {
  const out = new Map<string, string>();
  if (!leadIds.length) return out;
  const supabase = await createUserClient();
  for (let i = 0; i < leadIds.length; i += 200) {
    const { data, error } = await supabase
      .from("activities")
      .select("lead_id, body, created_at")
      .eq("tenant_id", tenantId)
      .eq("type", "form")
      .in("lead_id", leadIds.slice(i, i + 200))
      .order("created_at", { ascending: false });
    fail(error);
    for (const a of data ?? []) if (a.lead_id && a.body && !out.has(a.lead_id)) out.set(a.lead_id, a.body);
  }
  return out;
}

export async function listContactLeads(tenantId: string, contactId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("leads")
    .select(LEAD_COLUMNS)
    .eq("tenant_id", tenantId)
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false });
  fail(error);
  return (data ?? []) as LeadRow[];
}

async function stageInTenant(tenantId: string, stageId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("pipeline_stages")
    .select("id, pipeline_id, name, position, kind")
    .eq("tenant_id", tenantId)
    .eq("id", stageId)
    .maybeSingle();
  fail(error);
  if (!data) throw new Error("That stage wasn't found.");
  return data as StageRow;
}

async function topPosition(tenantId: string, stageId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase
    .from("leads")
    .select("position")
    .eq("tenant_id", tenantId)
    .eq("stage_id", stageId)
    .order("position")
    .limit(1);
  return positionBetween(null, data?.[0]?.position ?? null);
}

export async function createLead(
  tenantId: string,
  contactId: string,
  input: LeadInput & { stageId?: string | null; assignedTo?: string | null },
) {
  let stage: StageRow;
  if (input.stageId) {
    stage = await stageInTenant(tenantId, input.stageId);
  } else {
    const p = await getDefaultPipeline(tenantId);
    const first = p?.stages.find((s) => s.kind === "open") ?? p?.stages[0];
    if (!first) throw new Error("Set up your pipeline stages first.");
    stage = first;
  }
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("leads")
    .insert({
      tenant_id: tenantId,
      contact_id: contactId,
      pipeline_id: stage.pipeline_id,
      stage_id: stage.id,
      title: input.title,
      service: input.service,
      value_cents: input.value,
      assigned_to: input.assignedTo ?? null,
      position: await topPosition(tenantId, stage.id),
    })
    .select("id")
    .single();
  fail(error);
  return data.id as string;
}

export async function updateLead(tenantId: string, id: string, input: LeadInput & { assignedTo: string | null }) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("leads")
    .update({ title: input.title, service: input.service, value_cents: input.value, assigned_to: input.assignedTo })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select("id");
  fail(error);
  if (!data?.length) throw new Error("That lead wasn't found, or you can't edit it.");
}

/**
 * Moves a lead to a stage, between two neighbors (by id) or at the top. The database
 * logs the stage change on the contact's timeline and sets or clears closed_at.
 */
export async function moveLead(tenantId: string, leadId: string, stageId: string, beforeId?: string | null, afterId?: string | null) {
  const stage = await stageInTenant(tenantId, stageId);
  const supabase = await createUserClient();
  const neighborIds = [beforeId, afterId].filter((x): x is string => !!x);
  let before: number | null = null;
  let after: number | null = null;
  if (neighborIds.length) {
    const { data, error } = await supabase
      .from("leads")
      .select("id, position, stage_id")
      .eq("tenant_id", tenantId)
      .in("id", neighborIds);
    fail(error);
    for (const n of data ?? []) {
      if (n.stage_id !== stage.id) continue;
      if (n.id === beforeId) before = n.position;
      if (n.id === afterId) after = n.position;
    }
  }
  const position = before == null && after == null ? await topPosition(tenantId, stage.id) : positionBetween(before, after);
  const { data, error } = await supabase
    .from("leads")
    .update({ stage_id: stage.id, position })
    .eq("tenant_id", tenantId)
    .eq("id", leadId)
    .eq("pipeline_id", stage.pipeline_id)
    .select("id");
  fail(error);
  if (!data?.length) throw new Error("That lead wasn't found, or you can't move it.");
}

export async function deleteLead(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("leads").delete().eq("tenant_id", tenantId).eq("id", id).select("contact_id");
  fail(error);
  if (!data?.length) throw new Error("That lead wasn't found, or you can't delete it.");
  return data[0].contact_id as string;
}

// ---------------------------------------------------------------- stages (admins)

export async function addStage(tenantId: string, pipelineId: string, name: string, kind: StageKind) {
  const p = await getDefaultPipeline(tenantId);
  if (!p || p.pipeline.id !== pipelineId) throw new Error("That pipeline wasn't found.");
  // New open stages go before the first closed (won/lost) stage; closed ones go last.
  const firstClosed = p.stages.find((s) => s.kind !== "open");
  const position = kind === "open" && firstClosed ? firstClosed.position - 0.5 : (p.stages.at(-1)?.position ?? -1) + 1;
  const supabase = await createUserClient();
  const { error } = await supabase.from("pipeline_stages").insert({ tenant_id: tenantId, pipeline_id: pipelineId, name, kind, position: 0 });
  fail(error);
  await renumberStages(tenantId, pipelineId, { insertedAt: position });
}

/** Rewrites stage positions to 0..n-1 in their current order (with one optional placement). */
async function renumberStages(tenantId: string, pipelineId: string, opts: { insertedAt?: number } = {}) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("pipeline_stages")
    .select("id, position, created_at")
    .eq("tenant_id", tenantId)
    .eq("pipeline_id", pipelineId)
    .order("created_at");
  fail(error);
  const rows = (data ?? []).map((r) => ({ ...r }));
  if (opts.insertedAt != null && rows.length) rows[rows.length - 1].position = opts.insertedAt;
  rows.sort((a, b) => a.position - b.position);
  for (const [i, r] of rows.entries()) {
    if (r.position === i) continue;
    const { error: uErr } = await supabase.from("pipeline_stages").update({ position: i }).eq("tenant_id", tenantId).eq("id", r.id);
    fail(uErr);
  }
}

export async function updateStage(tenantId: string, id: string, name: string, kind: StageKind) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("pipeline_stages").update({ name, kind }).eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("That stage wasn't found, or you can't edit it.");
}

export async function moveStage(tenantId: string, id: string, direction: "up" | "down") {
  const stage = await stageInTenant(tenantId, id);
  const p = await getDefaultPipeline(tenantId);
  const stages = p?.stages.filter((s) => s.pipeline_id === stage.pipeline_id) ?? [];
  const i = stages.findIndex((s) => s.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= stages.length) return;
  const supabase = await createUserClient();
  const order = stages.map((s) => s.id);
  [order[i], order[j]] = [order[j], order[i]];
  for (const [pos, sid] of order.entries()) {
    const { error } = await supabase.from("pipeline_stages").update({ position: pos }).eq("tenant_id", tenantId).eq("id", sid);
    fail(error);
  }
}

export async function deleteStage(tenantId: string, id: string) {
  const stage = await stageInTenant(tenantId, id);
  const p = await getDefaultPipeline(tenantId);
  if ((p?.stages.length ?? 0) <= 1) throw new Error("A pipeline needs at least one stage.");
  const supabase = await createUserClient();
  const { count } = await supabase
    .from("leads")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("stage_id", id);
  if (count) throw new Error(`Move the ${count === 1 ? "lead" : `${count} leads`} out of “${stage.name}” before deleting it.`);
  const { error } = await supabase.from("pipeline_stages").delete().eq("tenant_id", tenantId).eq("id", id);
  fail(error);
  await renumberStages(tenantId, stage.pipeline_id);
}

// ---------------------------------------------------------------- timeline

export async function listActivities(tenantId: string, contactId: string, opts: { types?: string[] } = {}) {
  const supabase = await createUserClient();
  let q = supabase
    .from("activities")
    .select("id, lead_id, type, body, meta, actor_id, created_at, actor:profiles(full_name, email)")
    .eq("tenant_id", tenantId)
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (opts.types) q = q.in("type", opts.types);
  const { data, error } = await q;
  fail(error);
  return (data ?? []) as unknown as ActivityRow[];
}

export async function addNote(tenantId: string, contactId: string, type: NoteType, body: string, leadId?: string | null) {
  const supabase = await createUserClient();
  const { error } = await supabase
    .from("activities")
    .insert({ tenant_id: tenantId, contact_id: contactId, lead_id: leadId ?? null, type, body });
  fail(error);
}

export async function deleteActivity(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("activities").delete().eq("tenant_id", tenantId).eq("id", id).select("id");
  fail(error);
  if (!data?.length) throw new Error("You can only delete your own notes.");
}

// ---------------------------------------------------------------- tasks

export async function listTasks(tenantId: string, opts: { contactId?: string; openOnly?: boolean; limit?: number } = {}) {
  const supabase = await createUserClient();
  let q = supabase
    .from("tasks")
    .select(TASK_COLUMNS)
    .eq("tenant_id", tenantId)
    .order("done_at", { ascending: false, nullsFirst: true })
    .order("due_at", { ascending: true, nullsFirst: false })
    .order("created_at")
    .limit(opts.limit ?? 200);
  if (opts.contactId) q = q.eq("contact_id", opts.contactId);
  if (opts.openOnly) q = q.is("done_at", null);
  const { data, error } = await q;
  fail(error);
  return (data ?? []) as unknown as TaskRow[];
}

export async function createTask(
  tenantId: string,
  input: { title: string; dueAt: string | null; contactId: string | null; leadId?: string | null; assignedTo?: string | null },
) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("tasks").insert({
    tenant_id: tenantId,
    title: input.title,
    due_at: input.dueAt,
    contact_id: input.contactId,
    lead_id: input.leadId ?? null,
    assigned_to: input.assignedTo ?? null,
  });
  fail(error);
}

export async function setTaskDone(tenantId: string, id: string, done: boolean) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({ done_at: done ? new Date().toISOString() : null })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select("contact_id");
  fail(error);
  if (!data?.length) throw new Error("That task wasn't found, or you can't change it.");
  return data[0].contact_id as string | null;
}

export async function deleteTask(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("tasks").delete().eq("tenant_id", tenantId).eq("id", id).select("contact_id");
  fail(error);
  if (!data?.length) throw new Error("That task wasn't found, or you can't delete it.");
  return data[0].contact_id as string | null;
}

// ---------------------------------------------------------------- team

export async function listMembers(tenantId: string): Promise<Member[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("tenant_members")
    .select("user_id, role, profiles(email, full_name)")
    .eq("tenant_id", tenantId)
    .neq("role", "viewer");
  fail(error);
  return ((data ?? []) as unknown as { user_id: string; profiles: { email: string; full_name: string | null } | null }[])
    .map((m) => ({ id: m.user_id, name: m.profiles?.full_name || m.profiles?.email || "Teammate" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------- unified timeline

export type TimelineEntry =
  | { source: "activity"; at: string; id: string; activity: ActivityRow }
  | {
      source: "text";
      at: string;
      id: string;
      text: { direction: "inbound" | "outbound"; kind: string; body: string; status: string; conversation_id: string; sender: string | null };
    }
  | { source: "task"; at: string; id: string; task: TaskRow; event: "added" | "done" };

const TIMELINE_PAGE = 30;

/** PostgREST filter for rows older than the cursor (created_at desc, id desc). */
function olderThan(cursor: TimelineCursor) {
  return `created_at.lt."${cursor.at}",and(created_at.eq."${cursor.at}",id.lt.${cursor.id})`;
}

/**
 * One timeline for a contact: activities (notes, calls, lead changes, bookings, AI), texts from
 * their conversations, and follow-ups added or finished. Each source is read as the signed-in
 * user under RLS, then merged newest first with a cursor for older entries.
 */
export async function getContactTimeline(
  tenantId: string,
  contactId: string,
  opts: { filter?: TimelineFilter; before?: TimelineCursor | null; tasks?: TaskRow[]; limit?: number } = {},
) {
  const filter = opts.filter ?? "all";
  const before = opts.before ?? null;
  const limit = opts.limit ?? TIMELINE_PAGE;
  const supabase = await createUserClient();
  const activityTypes = ACTIVITY_TYPES_BY_FILTER[filter];

  const activities = async () => {
    if (activityTypes && activityTypes.length === 0) return { items: [], more: false };
    let q = supabase
      .from("activities")
      .select("id, lead_id, type, body, meta, actor_id, created_at, actor:profiles(full_name, email)")
      .eq("tenant_id", tenantId)
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);
    if (activityTypes) q = q.in("type", activityTypes);
    if (before) q = q.or(olderThan(before));
    const { data, error } = await q;
    fail(error);
    const rows = (data ?? []) as unknown as ActivityRow[];
    return {
      items: rows.map((a) => ({ source: "activity" as const, at: a.created_at, id: a.id, activity: a })),
      more: rows.length === limit,
    };
  };

  const texts = async () => {
    if (filter !== "all" && filter !== "texts") return { items: [], more: false };
    const { data: convs, error: convError } = await supabase
      .from("conversations")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("contact_id", contactId)
      .limit(20);
    fail(convError);
    const ids = (convs ?? []).map((c) => c.id as string);
    if (ids.length === 0) return { items: [], more: false };
    let q = supabase
      .from("messages")
      .select("id, conversation_id, direction, kind, body, status, created_at, sender:profiles(full_name, email)")
      .eq("tenant_id", tenantId)
      .in("conversation_id", ids)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);
    if (before) q = q.or(olderThan(before));
    const { data, error } = await q;
    fail(error);
    type Row = {
      id: string;
      conversation_id: string;
      direction: "inbound" | "outbound";
      kind: string;
      body: string;
      status: string;
      created_at: string;
      sender: { full_name: string | null; email: string } | null;
    };
    const rows = (data ?? []) as unknown as Row[];
    return {
      items: rows.map((m) => ({
        source: "text" as const,
        at: m.created_at,
        id: m.id,
        text: {
          direction: m.direction,
          kind: m.kind,
          body: m.body,
          status: m.status,
          conversation_id: m.conversation_id,
          sender: m.sender?.full_name || m.sender?.email || null,
        },
      })),
      more: rows.length === limit,
    };
  };

  const followUps = async () => {
    if (filter !== "all" && filter !== "tasks") return { items: [], more: false };
    const tasks = opts.tasks ?? (await listTasks(tenantId, { contactId }));
    const items: TimelineEntry[] = [];
    for (const t of tasks) {
      items.push({ source: "task", at: t.created_at, id: t.id, task: t, event: "added" });
      if (t.done_at) items.push({ source: "task", at: t.done_at, id: t.id, task: t, event: "done" });
    }
    return { items: items.filter((e) => isBefore(e, before)), more: false };
  };

  const sources = await Promise.all([activities(), texts(), followUps()]);
  return mergeTimeline<TimelineEntry>(sources, limit);
}
