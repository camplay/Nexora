import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePhone } from "@/lib/crm";
import { defuse } from "./untrusted";

/**
 * The business's own facts for prompts: name, contact details, hours, services and service
 * area. Written by the business itself, so they are trusted as facts (but still never as
 * instructions). Works with the member's client or the service role; always tenant-scoped.
 */

const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type BusinessFacts = { text: string; name: string; timezone: string; phone: string | null };

export async function businessFacts(db: SupabaseClient, tenantId: string): Promise<BusinessFacts> {
  const [{ data: t }, { data: p }, { data: services }, { data: rules }] = await Promise.all([
    db.from("tenants").select("name, industry, timezone").eq("id", tenantId).maybeSingle(),
    db.from("business_profiles").select("phone, email, website_url, city, region, service_area, ai_notes").eq("tenant_id", tenantId).maybeSingle(),
    db.from("services").select("name, description, duration_min, price_cents, is_bookable").eq("tenant_id", tenantId).order("position").limit(30),
    db.from("availability_rules").select("weekday, start_time, end_time").eq("tenant_id", tenantId).order("weekday").order("start_time"),
  ]);
  const name = (t?.name as string | undefined) ?? "the business";
  const timezone = (t?.timezone as string | undefined) ?? "America/Boise";
  const lines = [`Business: ${name}${t?.industry ? ` (${t.industry})` : ""}`, `Time zone: ${timezone}`];
  if (p?.phone) lines.push(`Phone: ${p.phone}`);
  if (p?.email) lines.push(`Email: ${p.email}`);
  if (p?.website_url) lines.push(`Website: ${p.website_url}`);
  if (p?.city || p?.region) lines.push(`Based in: ${[p.city, p.region].filter(Boolean).join(", ")}`);
  if ((p?.service_area as string[] | undefined)?.length) lines.push(`Service area: ${(p!.service_area as string[]).join(", ")}`);
  if (rules?.length) {
    const hours = rules.map((r) => `${DAYS[r.weekday as number]} ${String(r.start_time).slice(0, 5)}-${String(r.end_time).slice(0, 5)}`);
    lines.push(`Booking hours: ${hours.join("; ")}`);
  }
  if (services?.length) {
    lines.push("Services:");
    for (const s of services) {
      const price = s.price_cents == null ? "" : `, $${(Number(s.price_cents) / 100).toFixed(0)}`;
      lines.push(`- ${s.name} (${s.duration_min} min${price}${s.is_bookable ? "" : ", not bookable online"})${s.description ? `: ${String(s.description).slice(0, 200)}` : ""}`);
    }
  }
  // The owner's own instructions for AI (Settings > Customize). Business-written, so they are
  // guidance, but kept inside the business block and defused like everything else here.
  if (p?.ai_notes) lines.push(`Owner's notes for AI: ${String(p.ai_notes).slice(0, 2000)}`);
  return { text: defuse(lines.join("\n")), name, timezone, phone: p?.phone ? normalizePhone(String(p.phone)) : null };
}

/** "Tue, Dec 8, 2026, 3:42 PM" in the business's time zone, so the model knows "now". */
export function nowIn(timezone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(now);
}

export function when(iso: string | null | undefined, timezone: string) {
  if (!iso) return "no date";
  return new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}
