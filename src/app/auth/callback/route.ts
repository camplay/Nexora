import { NextResponse, type NextRequest } from "next/server";
import { createUserClient } from "@/server/db/server";

/** Completes email-link and OAuth sign-in by exchanging the one-time code for a session. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next") ?? "/continue";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/continue";

  if (code) {
    const supabase = await createUserClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  return NextResponse.redirect(new URL("/sign-in?error=link", url.origin));
}
