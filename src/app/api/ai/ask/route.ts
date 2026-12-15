import { NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { parseFocus } from "@/lib/ask-focus";
import { requireTenantRole } from "@/server/auth/tenant";
import { AiError } from "@/server/ai/errors";
import { askAssistant } from "@/server/services/ai-assistant";

/**
 * "Ask Nexora" from any screen. A route of its own (not a Server Action) so it gets enough
 * time for a question that needs a lookup: two AI passes of up to 50 seconds each.
 *
 * Same-origin JSON only: browsers won't send a cross-site JSON POST without a preflight we
 * never answer, and the Origin check below refuses anything else. The person must be a member
 * of the business; everything after that runs as them, under RLS.
 */
export const maxDuration = 120;

const body = z.object({
  slug: z.string().regex(/^[a-z0-9-]{1,63}$/),
  question: z.string().trim().min(1).max(2000),
  thread: z.uuid().nullable(),
  click: z.uuid(),
  focus: z.unknown().optional(),
}).strict();

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  return URL.parse(origin)?.host === request.headers.get("host");
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request) || !request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Type a question first (under 2,000 characters)." }, { status: 400 });
  const { slug, question, thread, click, focus } = parsed.data;
  try {
    const ctx = await requireTenantRole(slug, "viewer");
    const result = await askAssistant(ctx, thread, question, click, parseFocus(focus));
    return NextResponse.json(result);
  } catch (e) {
    unstable_rethrow(e);
    if (!(e instanceof AiError)) console.error("ask nexora failed", e);
    // AI errors carry plain messages written for people; anything else stays in the logs.
    const message = e instanceof AiError && e.message ? e.message : "Something went wrong. Please try again.";
    return NextResponse.json({ error: message }, { status: e instanceof AiError ? 409 : 500 });
  }
}
