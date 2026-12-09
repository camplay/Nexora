import "server-only";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";
import type { CampaignInput, CampaignStatus, LinkInput, ReportRow, SpendInput } from "@/lib/marketing/campaigns";

/**
 * Marketing data for the dashboard. Every query runs as the signed-in user, so RLS limits it to
 * the caller's business; every lookup by id is also filtered by the tenant id from the URL.
 */

export type CampaignRow = {
  id: string;
  name: string;
  slug: string;
  goal: string;
  channel: string;
  status: CampaignStatus;
  starts_on: string | null;
  ends_on: string | null;
  budget_cents: number | null;
  notes: string | null;
  created_at: string;
};
export type LinkRow = {
  id: string;
  label: string;
  destination: string;
  utm_source: string;
  utm_medium: string;
  utm_content: string | null;
  utm_term: string | null;
  created_at: string;
};
export type SpendRow = { id: string; campaign_id: string | null; channel: string; month: string; amount_cents: number; note: string | null };
export type ConnectionRow = {
  id: string;
  provider: string;
  external_id: string;
  display_name: string | null;
  status: "active" | "needs_reauth" | "revoked" | "error";
  last_error: string | null;
  connected_at: string;
  last_synced_at: string | null;
};
export type TouchRow = {
  id: string;
  kind: "form" | "booking" | "manual";
  channel: string;
  utm_source: string | null;
  utm_medium: string | null;
  landing_page: string | null;
  referrer_host: string | null;
  occurred_at: string;
  campaign: { id: string; name: string } | null;
};

export type CampaignReport = ReportRow & {
  id: string; name: string; slug: string; status: CampaignStatus; channel: string; goal: string; budget_cents: number | null;
};
export type ChannelReport = ReportRow & { channel: string };
export type MarketingReport = {
  window_days: number;
  model: "first" | "last";
  totals: ReportRow & { tracked_leads: number; active_campaigns: number };
  campaigns: CampaignReport[];
  channels: ChannelReport[];
};

const CAMPAIGN_COLUMNS = "id, name, slug, goal, channel, status, starts_on, ends_on, budget_cents, notes, created_at";

function fail(error: { message: string } | null) {
  if (!error) return;
  if (error.message.includes("marketing_campaigns_tenant_id_slug_key")) throw new Error("Another campaign already uses that link name. Pick a different one.");
  if (error.message.includes("row-level security")) throw new Error("You don't have permission to do that.");
  throw new Error(friendlyDbError(error.message));
}

const campaignRow = (tenantId: string, c: CampaignInput) => ({
  tenant_id: tenantId,
  name: c.name,
  slug: c.slug,
  goal: c.goal,
  channel: c.channel,
  status: c.status,
  starts_on: c.startsOn,
  ends_on: c.endsOn,
  budget_cents: c.budget,
  notes: c.notes,
});

export async function listCampaigns(tenantId: string): Promise<CampaignRow[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("marketing_campaigns").select(CAMPAIGN_COLUMNS).eq("tenant_id", tenantId).order("created_at", { ascending: false });
  fail(error);
  return (data ?? []) as CampaignRow[];
}

export async function getCampaign(tenantId: string, id: string): Promise<CampaignRow | null> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("marketing_campaigns").select(CAMPAIGN_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  fail(error);
  return data as CampaignRow | null;
}

export async function createCampaign(tenantId: string, c: CampaignInput): Promise<string> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("marketing_campaigns").insert(campaignRow(tenantId, c)).select("id").single();
  fail(error);
  return data!.id as string;
}

export async function updateCampaign(tenantId: string, id: string, c: CampaignInput) {
  const supabase = await createUserClient();
  const { tenant_id, ...row } = campaignRow(tenantId, c);
  const { error, count } = await supabase.from("marketing_campaigns").update(row, { count: "exact" }).eq("tenant_id", tenant_id).eq("id", id);
  fail(error);
  if (!count) throw new Error("That campaign wasn't found.");
}

export async function setCampaignStatus(tenantId: string, id: string, status: CampaignStatus) {
  const supabase = await createUserClient();
  const { error, count } = await supabase.from("marketing_campaigns").update({ status }, { count: "exact" }).eq("tenant_id", tenantId).eq("id", id);
  fail(error);
  if (!count) throw new Error("That campaign wasn't found.");
}

export async function deleteCampaign(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { error, count } = await supabase.from("marketing_campaigns").delete({ count: "exact" }).eq("tenant_id", tenantId).eq("id", id);
  fail(error);
  if (!count) throw new Error("Only owners and admins can delete campaigns.");
}

export async function listLinks(tenantId: string, campaignId: string): Promise<LinkRow[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("campaign_links")
    .select("id, label, destination, utm_source, utm_medium, utm_content, utm_term, created_at")
    .eq("tenant_id", tenantId)
    .eq("campaign_id", campaignId)
    .order("created_at");
  fail(error);
  return (data ?? []) as LinkRow[];
}

export async function addLink(tenantId: string, campaignId: string, l: LinkInput) {
  const supabase = await createUserClient();
  // tenant_id is set by the database from the campaign; it is passed so RLS can check it.
  const { error } = await supabase.from("campaign_links").insert({
    tenant_id: tenantId, campaign_id: campaignId, label: l.label, destination: l.destination,
    utm_source: l.source, utm_medium: l.medium, utm_content: l.content, utm_term: l.term,
  });
  fail(error);
}

export async function deleteLink(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("campaign_links").delete().eq("tenant_id", tenantId).eq("id", id);
  fail(error);
}

export async function listSpend(tenantId: string, campaignId?: string): Promise<SpendRow[]> {
  const supabase = await createUserClient();
  let q = supabase.from("marketing_spend").select("id, campaign_id, channel, month, amount_cents, note").eq("tenant_id", tenantId);
  if (campaignId) q = q.eq("campaign_id", campaignId);
  const { data, error } = await q.order("month", { ascending: false }).limit(200);
  fail(error);
  return (data ?? []) as SpendRow[];
}

export async function addSpend(tenantId: string, campaignId: string | null, s: SpendInput) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("marketing_spend").insert({
    tenant_id: tenantId, campaign_id: campaignId, channel: s.channel, month: `${s.month}-01`, amount_cents: s.amount, note: s.note,
  });
  fail(error);
}

export async function deleteSpend(tenantId: string, id: string) {
  const supabase = await createUserClient();
  const { error, count } = await supabase.from("marketing_spend").delete({ count: "exact" }).eq("tenant_id", tenantId).eq("id", id);
  fail(error);
  if (!count) throw new Error("Only owners and admins can change spend.");
}

export async function getReport(tenantId: string, from: Date, to: Date): Promise<MarketingReport> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("marketing_report", { p_tenant: tenantId, p_from: from.toISOString(), p_to: to.toISOString() });
  fail(error);
  return data as MarketingReport;
}

export async function getSettings(tenantId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("marketing_settings").select("attribution_window_days, attribution_model").eq("tenant_id", tenantId).maybeSingle();
  fail(error);
  return { windowDays: data?.attribution_window_days ?? 30, model: (data?.attribution_model ?? "last") as "first" | "last" };
}

export async function saveSettings(tenantId: string, s: { windowDays: number; model: "first" | "last" }) {
  const supabase = await createUserClient();
  const { error } = await supabase
    .from("marketing_settings")
    .upsert({ tenant_id: tenantId, attribution_window_days: s.windowDays, attribution_model: s.model }, { onConflict: "tenant_id" });
  fail(error);
}

export async function listConnections(tenantId: string): Promise<ConnectionRow[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("integration_connections")
    .select("id, provider, external_id, display_name, status, last_error, connected_at, last_synced_at")
    .eq("tenant_id", tenantId)
    .order("provider");
  fail(error);
  return (data ?? []) as ConnectionRow[];
}

/** Where a lead came from, newest first, for the lead page. */
export async function leadTouches(tenantId: string, leadId: string): Promise<TouchRow[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("marketing_touches")
    .select("id, kind, channel, utm_source, utm_medium, landing_page, referrer_host, occurred_at, campaign:marketing_campaigns(id, name)")
    .eq("tenant_id", tenantId)
    .eq("lead_id", leadId)
    .order("occurred_at", { ascending: false });
  fail(error);
  return (data ?? []) as unknown as TouchRow[];
}

/** Credits a lead to a campaign by hand (a phone call from a flyer). */
export async function addManualTouch(tenantId: string, input: { contactId: string; leadId: string; campaignId: string; channel: string }) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("marketing_touches").insert({
    tenant_id: tenantId, contact_id: input.contactId, lead_id: input.leadId, campaign_id: input.campaignId,
    kind: "manual", channel: input.channel,
  });
  fail(error);
}

/** Recent leads, for crediting one to a campaign by hand. */
export async function recentLeads(tenantId: string): Promise<{ id: string; contact_id: string; title: string; contact: { name: string } | null }[]> {
  const supabase = await createUserClient();
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("leads")
    .select("id, contact_id, title, contact:contacts(name)")
    .eq("tenant_id", tenantId)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(100);
  fail(error);
  return (data ?? []) as unknown as { id: string; contact_id: string; title: string; contact: { name: string } | null }[];
}

/** The address of the business's live website, used as the default page for new links. */
export async function websiteUrl(tenantId: string, platformUrl: string): Promise<string> {
  const supabase = await createUserClient();
  const { data: sites } = await supabase.from("sites").select("id, slug, status").eq("tenant_id", tenantId).order("created_at").limit(5);
  const site = (sites ?? []).find((s) => s.status === "live") ?? sites?.[0];
  if (!site) return "https://";
  const { data: domain } = await supabase
    .from("domains").select("hostname").eq("tenant_id", tenantId).eq("site_id", site.id).eq("is_primary", true).eq("status", "active").maybeSingle();
  return domain ? `https://${domain.hostname}/` : `${platformUrl.replace(/\/$/, "")}/sites/${site.slug}`;
}
