import { cleanTouch } from "@/lib/marketing/touch";
import { recordWebsiteTouch } from "@/server/integrations/marketing-touch";
import { after, NextResponse, type NextRequest } from "next/server";
import { siteFormSchema, type SiteFormResult } from "@/lib/site-form";
import { FormRejected, hashIp, notifyOwners, saveSubmission, turnstileNeeded, verifyTurnstile } from "@/server/integrations/site-forms";
import { respondToNewLead } from "@/server/jobs/ai-triggers";

// The optional AI lead response runs after the visitor gets their answer.
export const maxDuration = 60;

/**
 * Website contact form endpoint. Public: any visitor of a live site posts here (the proxy
 * lets /api/site-form through on client domains too). Order: size and field checks, the
 * hidden honeypot, Turnstile, then the database (which rate-limits and checks the site is
 * live), then the owner email. Nothing about the business is returned to the visitor.
 */
export async function POST(request: NextRequest) {
  const reply = (body: SiteFormResult, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

  if (Number(request.headers.get("content-length") ?? 0) > 20_000) return reply({ ok: false, error: "That message is too long." }, 413);
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return reply({ ok: false, error: "Please check the form and try again." }, 400);
  }
  const parsed = siteFormSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0] ?? "form")] ??= issue.message;
    return reply({ ok: false, error: "Please check the highlighted fields.", fieldErrors }, 400);
  }
  const data = parsed.data;

  // Bots that fill the hidden field get a normal-looking success and nothing is saved.
  if (data.website) return reply({ ok: true });

  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  // Browsers always send Origin with this POST; a request without one is a script.
  const origin = request.headers.get("origin");
  const host = origin ? URL.parse(origin)?.hostname?.toLowerCase() ?? null : null;
  if (!host) return reply({ ok: false, error: "Please send the form from the website." }, 403);
  // The widget only runs on hosts listed with Cloudflare. Everything else must pass it too,
  // except the site's own custom domains that aren't on the list.
  if ((await turnstileNeeded(host, data.siteId)) && !(await verifyTurnstile(data.turnstileToken, ip))) {
    return reply({ ok: false, error: "We couldn't confirm you're not a robot. Please try again." }, 400);
  }

  try {
    const result = await saveSubmission(data, hashIp(ip, data.siteId));
    await notifyOwners(result, data);
    // Browsers that block storage send no touch; fall back to the tags on the current page.
    const touch = data.touch ?? cleanTouch({ ...data.utm, referrer_host: URL.parse(data.utm.referrer ?? "")?.hostname, landing_page: data.page });
    after(() => recordWebsiteTouch({ siteId: data.siteId, kind: "form", contactId: result.contact_id, leadId: result.lead_id, touch }));
    // Off unless the business switched on "Answer new website leads" (AI > Settings).
    after(() => respondToNewLead({ tenantId: result.tenant_id, contactId: result.contact_id, leadId: result.lead_id }));
    return reply({ ok: true });
  } catch (e) {
    if (e instanceof FormRejected) return reply({ ok: false, error: e.message }, e.status);
    console.error("site-form: save failed", e);
    return reply({ ok: false, error: "Sorry, your message didn't go through. Please call us instead." }, 500);
  }
}
