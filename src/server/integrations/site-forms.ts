import "server-only";
import { createHash } from "node:crypto";
import { publicEnv, serverEnv } from "@/env";
import { createServiceRoleClient } from "@/server/db/admin";
import { formatPhone } from "@/lib/crm";
import { turnstileHostList, type SiteFormData } from "@/lib/site-form";

/**
 * Website contact form, server side. The route has already validated the fields; this
 * checks spam protection, saves the message through submit_site_form() (service role,
 * the only caller allowed) and emails the business owners.
 */

export type SubmitResult = {
  tenant_id: string;
  tenant_slug: string;
  business_name: string;
  site_name: string;
  contact_id: string;
  lead_id: string | null;
  new_contact: boolean;
  notify: string[];
};

export class FormRejected extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/**
 * Hostnames where the Turnstile widget works. Cloudflare's free plan limits a widget to a
 * list of hostnames, so client domains not on the list skip it (honeypot and rate limits
 * still apply). The Nexora app's own host is always included.
 */
export function turnstileHosts(): string[] {
  const env = serverEnv();
  if (!env.TURNSTILE_SECRET_KEY || !publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return [];
  return turnstileHostList(publicEnv.NEXT_PUBLIC_SITE_URL, env.TURNSTILE_HOSTNAMES);
}

/** Whether a form sent from this host must carry a valid Turnstile token. */
export function turnstileRequired(host: string | null) {
  if (!host) return false;
  const h = host.toLowerCase().split(":")[0];
  return turnstileHosts().some((t) => h === t || h.endsWith(`.${t}`));
}

/**
 * Whether a form post claiming to come from this host may skip Turnstile. Only a site's own
 * custom domain that is not on the Turnstile list may (the widget can't run there). Any other
 * host, including a missing or made-up one, must pass Turnstile when it is configured, so a
 * script can't skip the check by leaving out or faking the Origin header.
 */
export async function turnstileNeeded(host: string | null, siteId: string): Promise<boolean> {
  if (turnstileHosts().length === 0) return false;
  if (!host || turnstileRequired(host)) return true;
  return !(await siteHasDomain(siteId, host));
}

async function siteHasDomain(siteId: string, host: string): Promise<boolean> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.from("domains").select("id").eq("site_id", siteId).eq("hostname", host.toLowerCase()).limit(1);
  if (error) return false;
  return (data ?? []).length > 0;
}

export async function verifyTurnstile(token: string, ip: string | null): Promise<boolean> {
  const secret = serverEnv().TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body, signal: AbortSignal.timeout(8000) });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

/** A one-way fingerprint of the visitor's IP for rate limits; the IP itself is never stored. */
export function hashIp(ip: string | null, siteId: string) {
  if (!ip) return null;
  // A dedicated salt, so rotating the service-role key doesn't reset rate limits.
  const env = serverEnv();
  const salt = env.IP_HASH_SALT ?? env.SUPABASE_SERVICE_ROLE_KEY ?? "nexora";
  return createHash("sha256").update(`${salt}:${siteId}:${ip}`).digest("hex");
}

export async function saveSubmission(data: SiteFormData, ipHash: string | null): Promise<SubmitResult> {
  const supabase = createServiceRoleClient();
  const { data: result, error } = await supabase.rpc("submit_site_form", {
    p_site: data.siteId,
    p_name: data.name,
    p_email: data.email,
    p_phone: data.phone,
    p_message: data.message,
    p_service: data.service,
    p_page: data.page,
    p_utm: data.utm,
    p_ip_hash: ipHash,
  });
  if (error) {
    if (error.message.includes("too many messages")) throw new FormRejected("Thanks! We've already received several messages from you. Please call us if it's urgent.", 429);
    if (error.message.includes("not accepting")) throw new FormRejected("This form isn't accepting messages right now. Please call us instead.", 404);
    if (/required|invalid/.test(error.message)) throw new FormRejected("Please check the form and try again.");
    throw new Error(`submit_site_form failed: ${error.message}`);
  }
  return result as SubmitResult;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function ownerEmail(result: SubmitResult, data: SiteFormData) {
  const siteName = result.site_name || result.business_name;
  const link = `${publicEnv.NEXT_PUBLIC_SITE_URL}/app/${result.tenant_slug}/contacts/${result.contact_id}`;
  const rows: [string, string | null][] = [
    ["Name", data.name],
    ["Phone", data.phone ? formatPhone(data.phone) : null],
    ["Email", data.email],
    ["Service", data.service],
    ["Page", data.page],
  ];
  const subject = `New website message from ${data.name}`;
  const text = [
    `${data.name} sent a message on ${siteName}.`,
    "",
    ...rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    "",
    data.message,
    "",
    `${result.new_contact ? "They were added to your contacts" : "They're already in your contacts"} and the lead is in your pipeline:`,
    link,
  ].join("\n");
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#0B1220">
<p><strong>${escapeHtml(data.name)}</strong> sent a message on ${escapeHtml(siteName)}.</p>
<table style="border-collapse:collapse">${rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#64748b">${k}</td><td style="padding:2px 0">${escapeHtml(v!)}</td></tr>`)
    .join("")}</table>
<p style="white-space:pre-wrap;border-left:3px solid #00D4B4;padding-left:12px">${escapeHtml(data.message)}</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#0B1220;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open in Nexora</a></p>
<p style="color:#64748b;font-size:13px">${result.new_contact ? "They were added to your contacts." : "They were already in your contacts."} Reply to this email to answer ${escapeHtml(data.name)} directly${data.email ? "" : " (they left no email, so call or text them)"}.</p>
</div>`;
  return { subject, text, html };
}

/** Emails the owners through Resend. Returns false (and never throws) when it can't. */
export async function notifyOwners(result: SubmitResult, data: SiteFormData): Promise<boolean> {
  const env = serverEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || result.notify.length === 0) return false;
  const { subject, text, html } = ownerEmail(result, data);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: result.notify.slice(0, 50),
        subject,
        text,
        html,
        ...(data.email ? { reply_to: data.email } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error("site-form: owner email failed", res.status, await res.text().catch(() => ""));
      return false;
    }
    return true;
  } catch (e) {
    console.error("site-form: owner email failed", e);
    return false;
  }
}
