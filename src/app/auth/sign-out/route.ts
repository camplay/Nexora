import { NextResponse, type NextRequest } from "next/server";
import { createUserClient } from "@/server/db/server";
import { IMPERSONATION_COOKIE } from "@/server/auth/tenant";

export async function POST(request: NextRequest) {
  const supabase = await createUserClient();
  await supabase.auth.signOut();
  const res = NextResponse.redirect(new URL("/sign-in", request.nextUrl.origin), { status: 303 });
  res.cookies.delete(IMPERSONATION_COOKIE);
  return res;
}
