import { NextResponse, type NextRequest } from "next/server";
import { IMPERSONATION_COOKIE } from "@/server/auth/tenant";
import { endImpersonation } from "@/server/services/tenants";

export async function POST(request: NextRequest) {
  const id = request.cookies.get(IMPERSONATION_COOKIE)?.value;
  if (id) await endImpersonation(id);
  const res = NextResponse.redirect(new URL("/admin", request.nextUrl.origin), { status: 303 });
  res.cookies.delete(IMPERSONATION_COOKIE);
  return res;
}
