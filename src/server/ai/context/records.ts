import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanSearch, formatPhone } from "@/lib/crm";
import { when } from "./business";
import { untrusted } from "./untrusted";
import { valueLines, type CustomField, type CustomValues } from "@/lib/custom-fields";

/**
 * Business records for prompts. Each retriever selects only the fields a feature needs (never
 * token hashes, booking secrets, Twilio ids or provider costs), caps how many rows it sends,
 * and wraps anything a customer wrote. Interactive features pass the member's own client, so
 * RLS limits AI to what that person can already see.
 *
 * Every record is shown with a reference like [contact:<id>]. Answers may only link to
 * references that were in the prompt (`known`), so AI can't invent links.
 */

export type RecordKind = "contact" | "lead" | "appointment" | "conversation" | "task";
export type KnownRecords = Map<string, { kind: RecordKind; label: string }>;

export function newKnown(): KnownRecords {
  return new Map();
}

export function ref(known: KnownRecords, kind: RecordKind, id: string, label: string) {
  known.set(id, { kind, label: label.slice(0, 80) });
  return `[${kind}:${id}]`;
}

/** Name of a person as a customer typed it: wrapped, since it is customer text. */
export function name(n: unknown) {
  return untrusted("customer_name", String(n ?? "Unknown"));
}

const money = (cents: unknown) => (cents == null ? "" : ` worth $${Math.round(Number(cents) / 100)}`);

/** Words from a question worth looking up as customer names. */
export function searchTerms(question: string) {
  const stop = new Set(["the", "and", "for", "with", "what", "when", "who", "how", "many", "this", "that", "week", "month", "today", "lead", "leads",
    "customer", "customers", "appointment", "appointments", "task", "tasks", "text", "texts", "show", "list", "about", "from", "have", "does", "did",
    "was", "were", "are", "any", "all", "my", "our", "new", "next", "last", "open", "need", "should", "can", "you", "please", "tell", "give", "me"]);
  return [...new Set(cleanSearch(question).toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter((w) => w.length >= 3 && !stop.has(w)))].slice(0, 5);
}

/** A broad picture of the business for the assistant. */
export async function businessSnapshot(
  db: SupabaseClient,
  tenantId: string,
  timezone: string,
  question: string,
  opts: { conversations: boolean },
) {
  const known = newKnown();
  const now = Date.now();
  const since30 = new Date(now - 30 * 86_400_000).toISOString();
  const in14 = new Date(now + 14 * 86_400_000).toISOString();
  const ago7 = new Date(now - 7 * 86_400_000).toISOString();
  const terms = searchTerms(question);

  const [stages, leads, tasks, appts, convs, matches] = await Promise.all([
    db.from("pipeline_stages").select("id, name, kind, position").eq("tenant_id", tenantId).order("position"),
    db.from("leads")
      .select("id, title, service, value_cents, source, stage_id, created_at, closed_at, contact:contacts(id, name)")
      .eq("tenant_id", tenantId)
      .or(`closed_at.is.null,created_at.gte.${since30}`)
      .order("created_at", { ascending: false })
      .limit(60),
    db.from("tasks").select("id, title, due_at, contact:contacts(id, name)").eq("tenant_id", tenantId).is("done_at", null)
      .order("due_at", { ascending: true, nullsFirst: false }).limit(30),
    db.from("appointments").select("id, service_name, starts_at, status, contact:contacts(id, name)").eq("tenant_id", tenantId)
      .gte("starts_at", ago7).lte("starts_at", in14).order("starts_at").limit(40),
    opts.conversations
      ? db.from("conversations").select("id, phone, last_message_at, last_message_preview, unread_count, contact:contacts(id, name)")
          .eq("tenant_id", tenantId).order("last_message_at", { ascending: false }).limit(10)
      : Promise.resolve({ data: [] as never[] }),
    terms.length
      ? db.from("contacts").select("id, name, email, phone, tags, created_at").eq("tenant_id", tenantId)
          .or(terms.map((t) => `name.ilike.%${t}%`).join(",")).limit(10)
      : Promise.resolve({ data: [] as never[] }),
  ]);

  const stageName = new Map((stages.data ?? []).map((s) => [s.id as string, `${s.name} (${s.kind})`]));
  const out: string[] = [];

  const open = (leads.data ?? []).filter((l) => !l.closed_at);
  const counts = new Map<string, number>();
  for (const l of open) counts.set(l.stage_id as string, (counts.get(l.stage_id as string) ?? 0) + 1);
  out.push(`## Pipeline (open leads by stage)\n${(stages.data ?? []).map((s) => `- ${s.name} (${s.kind}): ${counts.get(s.id as string) ?? 0}`).join("\n") || "No stages set up."}`);

  out.push(`## Leads (open, plus any created in the last 30 days; newest first)\n${
    (leads.data ?? []).map((l) => {
      const c = l.contact as unknown as { id: string; name: string } | null;
      return `- ${ref(known, "lead", l.id as string, String(l.title))} "${l.title}"${l.service ? ` for ${l.service}` : ""}${money(l.value_cents)}; stage ${stageName.get(l.stage_id as string) ?? "?"}; source ${l.source}; created ${when(l.created_at as string, timezone)}${l.closed_at ? `; closed ${when(l.closed_at as string, timezone)}` : ""}${c ? `; customer ${ref(known, "contact", c.id, c.name)} ${name(c.name)}` : ""}`;
    }).join("\n") || "None."
  }`);

  out.push(`## Open tasks (soonest due first)\n${
    (tasks.data ?? []).map((t) => {
      const c = t.contact as unknown as { id: string; name: string } | null;
      return `- ${ref(known, "task", t.id as string, String(t.title))} ${t.title}; due ${t.due_at ? when(t.due_at as string, timezone) : "no date"}${c ? `; customer ${ref(known, "contact", c.id, c.name)} ${name(c.name)}` : ""}`;
    }).join("\n") || "None."
  }`);

  out.push(`## Appointments (last 7 days and next 14 days)\n${
    (appts.data ?? []).map((a) => {
      const c = a.contact as unknown as { id: string; name: string } | null;
      return `- ${ref(known, "appointment", a.id as string, String(a.service_name))} ${a.service_name}, ${when(a.starts_at as string, timezone)}, ${a.status}${c ? `; customer ${ref(known, "contact", c.id, c.name)} ${name(c.name)}` : ""}`;
    }).join("\n") || "None."
  }`);

  if (opts.conversations) {
    out.push(`## Recent text conversations\n${
      ((convs.data ?? []) as Record<string, unknown>[]).map((v) => {
        const c = v.contact as { id: string; name: string } | null;
        const label = c?.name ?? formatPhone(v.phone as string);
        return `- ${ref(known, "conversation", v.id as string, label)} with ${c ? `${ref(known, "contact", c.id, c.name)} ${name(c.name)}` : formatPhone(v.phone as string)}; last message ${when(v.last_message_at as string, timezone)}${Number(v.unread_count) ? `; ${v.unread_count} unread` : ""}; last text: ${untrusted("text_message", v.last_message_preview as string)}`;
      }).join("\n") || "None."
    }`);
  }

  if ((matches.data ?? []).length) {
    out.push(`## Customers matching names in the question\n${
      ((matches.data ?? []) as Record<string, unknown>[]).map((c) =>
        `- ${ref(known, "contact", c.id as string, String(c.name))} ${name(c.name)}${c.phone ? `; phone ${formatPhone(c.phone as string)}` : ""}${c.email ? `; email ${untrusted("customer_email", c.email as string)}` : ""}${(c.tags as string[])?.length ? `; tags ${(c.tags as string[]).join(", ")}` : ""}; added ${when(c.created_at as string, timezone)}`,
      ).join("\n")
    }`);
  }
  return { text: out.join("\n\n"), known };
}

/** One customer with their leads, timeline and appointments (for "next step"). */
export async function customerDossier(db: SupabaseClient, tenantId: string, contactId: string, timezone: string) {
  const known = newKnown();
  const [{ data: c }, { data: leads }, { data: acts }, { data: appts }, { data: tasks }, { data: stages }, { data: fieldDefs }] = await Promise.all([
    db.from("contacts").select("id, name, email, phone, address, source, tags, created_at, custom").eq("tenant_id", tenantId).eq("id", contactId).maybeSingle(),
    db.from("leads").select("id, title, service, value_cents, stage_id, created_at, closed_at, custom").eq("tenant_id", tenantId).eq("contact_id", contactId)
      .order("created_at", { ascending: false }).limit(10),
    db.from("activities").select("type, body, meta, created_at").eq("tenant_id", tenantId).eq("contact_id", contactId)
      .order("created_at", { ascending: false }).limit(30),
    db.from("appointments").select("id, service_name, starts_at, status").eq("tenant_id", tenantId).eq("contact_id", contactId)
      .order("starts_at", { ascending: false }).limit(10),
    db.from("tasks").select("id, title, due_at, done_at").eq("tenant_id", tenantId).eq("contact_id", contactId).order("created_at", { ascending: false }).limit(10),
    db.from("pipeline_stages").select("id, name, kind, position, pipeline_id").eq("tenant_id", tenantId).order("position"),
    db.from("custom_fields").select("id, entity, label, kind, options, position").eq("tenant_id", tenantId).order("position"),
  ]);
  if (!c) return null;
  const defs = (fieldDefs ?? []) as CustomField[];
  // The business's own fields; typed by staff, but shown as data all the same.
  const fieldText = (entity: "contact" | "lead", values: unknown) => {
    const out = valueLines(defs.filter((f) => f.entity === entity), values as CustomValues);
    return out.length ? untrusted("custom_fields", out.join("; ")) : "";
  };
  const stageName = new Map((stages ?? []).map((s) => [s.id as string, `${s.name} (${s.kind})`]));
  const lines: string[] = [];
  lines.push(`## Customer ${ref(known, "contact", c.id as string, String(c.name))}\nName: ${name(c.name)}\nPhone: ${c.phone ? formatPhone(c.phone as string) : "none"}\nEmail: ${c.email ? untrusted("customer_email", c.email as string) : "none"}\nAddress: ${c.address ? untrusted("customer_address", c.address as string) : "none"}\nSource: ${c.source}; tags: ${(c.tags as string[]).join(", ") || "none"}; added ${when(c.created_at as string, timezone)}${fieldText("contact", c.custom) ? `\nDetails: ${fieldText("contact", c.custom)}` : ""}`);
  lines.push(`## Their leads\n${(leads ?? []).map((l) => `- ${ref(known, "lead", l.id as string, String(l.title))} "${l.title}"${l.service ? ` for ${l.service}` : ""}${money(l.value_cents)}; stage ${stageName.get(l.stage_id as string) ?? "?"}; created ${when(l.created_at as string, timezone)}${l.closed_at ? "; closed" : ""}${fieldText("lead", l.custom) ? `; details: ${fieldText("lead", l.custom)}` : ""}`).join("\n") || "None."}`);
  lines.push(`## Pipeline stages (for moving a lead)\n${(stages ?? []).map((s) => `- [stage:${s.id}] ${s.name} (${s.kind})`).join("\n")}`);
  lines.push(`## Timeline (newest first)\n${(acts ?? []).map((a) => {
    const fromCustomer = a.type === "form" || a.type === "sms";
    const body = a.body ? (fromCustomer ? untrusted(a.type === "form" ? "website_message" : "text_message", a.body as string) : String(a.body).slice(0, 500)) : "";
    return `- ${when(a.created_at as string, timezone)} ${a.type}${body ? `: ${body}` : ""}`;
  }).join("\n") || "Nothing yet."}`);
  lines.push(`## Appointments\n${(appts ?? []).map((a) => `- ${ref(known, "appointment", a.id as string, String(a.service_name))} ${a.service_name}, ${when(a.starts_at as string, timezone)}, ${a.status}`).join("\n") || "None."}`);
  lines.push(`## Tasks\n${(tasks ?? []).map((t) => `- ${t.title}; due ${t.due_at ? when(t.due_at as string, timezone) : "no date"}${t.done_at ? " (done)" : ""}`).join("\n") || "None."}`);
  const stageIds = new Set((stages ?? []).map((s) => s.id as string));
  return { text: lines.join("\n\n"), known, contactName: String(c.name), stageIds, openLeadIds: (leads ?? []).filter((l) => !l.closed_at).map((l) => l.id as string) };
}

/** One text conversation, oldest first, for reply drafts. */
export async function conversationTranscript(db: SupabaseClient, tenantId: string, conversationId: string, timezone: string) {
  const [{ data: conv }, { data: msgs }] = await Promise.all([
    db.from("conversations").select("id, phone, contact:contacts(id, name)").eq("tenant_id", tenantId).eq("id", conversationId).maybeSingle(),
    db.from("messages").select("direction, kind, body, created_at").eq("tenant_id", tenantId).eq("conversation_id", conversationId)
      .order("created_at", { ascending: false }).limit(20),
  ]);
  if (!conv) return null;
  const contact = conv.contact as unknown as { id: string; name: string } | null;
  const lines = [...(msgs ?? [])].reverse().map((m) =>
    m.direction === "inbound"
      ? `- ${when(m.created_at as string, timezone)} CUSTOMER: ${untrusted("text_message", m.body as string)}`
      : `- ${when(m.created_at as string, timezone)} BUSINESS${m.kind === "manual" ? "" : ` (${m.kind})`}: ${String(m.body).slice(0, 600)}`,
  );
  const lastInbound = (msgs ?? []).find((m) => m.direction === "inbound");
  return {
    text: `Customer: ${contact ? name(contact.name) : formatPhone(conv.phone as string)}\n\n## Conversation (oldest first)\n${lines.join("\n") || "No messages yet."}`,
    phone: conv.phone as string,
    contactId: contact?.id ?? null,
    lastInbound: lastInbound ? { body: String(lastInbound.body), at: String(lastInbound.created_at) } : null,
  };
}

/**
 * Today's work for one team member's "plan my day": appointments today, and open tasks that
 * are overdue, due today or have no date. Uses the member's own client (RLS applies).
 */
export async function dayAgenda(db: SupabaseClient, tenantId: string, timezone: string, range: { start: string; end: string }, userId: string) {
  const known = newKnown();
  const [appts, tasks, leads] = await Promise.all([
    db.from("appointments").select("id, service_name, starts_at, ends_at, status, address, assigned_to, contact:contacts(id, name)")
      .eq("tenant_id", tenantId).gte("starts_at", range.start).lt("starts_at", range.end).neq("status", "cancelled").order("starts_at").limit(30),
    db.from("tasks").select("id, title, due_at, assigned_to, contact:contacts(id, name)").eq("tenant_id", tenantId).is("done_at", null)
      .or(`due_at.lt.${range.end},due_at.is.null`).order("due_at", { ascending: true, nullsFirst: false }).limit(30),
    db.from("leads").select("id, title, service, created_at, contact:contacts(id, name), stage:pipeline_stages!inner(kind)")
      .eq("tenant_id", tenantId).eq("stage.kind", "open").order("updated_at", { ascending: true }).limit(10),
  ]);
  const mine = (assigned: unknown) => (assigned === userId ? " (assigned to you)" : assigned ? " (assigned to someone else)" : "");
  const out: string[] = [];
  out.push(`## Appointments today\n${
    (appts.data ?? []).map((a) => {
      const c = a.contact as unknown as { id: string; name: string } | null;
      return `- ${ref(known, "appointment", a.id as string, String(a.service_name))} ${a.service_name}, ${when(a.starts_at as string, timezone)} to ${when(a.ends_at as string, timezone)}, ${a.status}${mine(a.assigned_to)}${a.address ? `; address ${untrusted("address", a.address as string)}` : ""}${c ? `; customer ${ref(known, "contact", c.id, c.name)} ${name(c.name)}` : ""}`;
    }).join("\n") || "None."
  }`);
  out.push(`## Open tasks (overdue, due today, or no date)\n${
    (tasks.data ?? []).map((t) => {
      const c = t.contact as unknown as { id: string; name: string } | null;
      const due = t.due_at ? (String(t.due_at) < range.start ? `overdue since ${when(t.due_at as string, timezone)}` : `due ${when(t.due_at as string, timezone)}`) : "no date";
      return `- ${ref(known, "task", t.id as string, String(t.title))} ${t.title}; ${due}${mine(t.assigned_to)}${c ? `; customer ${ref(known, "contact", c.id, c.name)} ${name(c.name)}` : ""}`;
    }).join("\n") || "None."
  }`);
  out.push(`## Open leads that have waited longest\n${
    (leads.data ?? []).map((l) => {
      const c = l.contact as unknown as { id: string; name: string } | null;
      return `- ${ref(known, "lead", l.id as string, String(l.title))} "${l.title}"${l.service ? ` for ${l.service}` : ""}; created ${when(l.created_at as string, timezone)}${c ? `; customer ${ref(known, "contact", c.id, c.name)} ${name(c.name)}` : ""}`;
    }).join("\n") || "None."
  }`);
  return { text: out.join("\n\n"), known };
}
