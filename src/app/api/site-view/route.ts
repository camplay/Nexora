import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { countSiteView } from "@/server/integrations/site-views";

/**
 * Page view beacon from public client websites (the proxy lets /api/site-view through on
 * client domains). Counts only; nothing identifies the visitor. Bots, oversized bodies and
 * bad input get a quiet 204 so nothing is learned from the answer.
 */
const schema = z.object({
  siteId: z.uuid(),
  path: z.string().max(300).regex(/^\/[^\s]*$/),
  source: z.string().trim().max(100).default(""),
  medium: z.string().trim().max(60).default(""),
  campaign: z.string().trim().max(100).default(""),
});

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pingdom|monitor|curl|wget|python|axios|node-fetch/i;

export async function POST(request: NextRequest) {
  const done = new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (Number(request.headers.get("content-length") ?? 0) > 2_000) return done;
  if (BOT.test(request.headers.get("user-agent") ?? "")) return done;
  // Prefetches and requests from other sites are not views.
  if (request.headers.get("purpose") === "prefetch" || request.headers.get("sec-purpose")?.includes("prefetch")) return done;
  const origin = request.headers.get("origin");
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  if (origin && URL.parse(origin)?.hostname?.toLowerCase() !== host) return done;
  let raw: unknown;
  try {
    raw = JSON.parse(await request.text());
  } catch {
    return done;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return done;
  try {
    await countSiteView(parsed.data);
  } catch (e) {
    console.error("site-view: count failed", e);
  }
  return done;
}
