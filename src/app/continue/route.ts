import { NextResponse, type NextRequest } from "next/server";
import { createUserClient } from "@/server/db/server";
import { getCurrentProfile } from "@/server/auth/session";

/** Sends a signed-in user to the right place: admin console, or their business dashboard. */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const supabase = await createUserClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/sign-in", origin));

  const profile = await getCurrentProfile();
  if (profile?.needs_mfa) return NextResponse.redirect(new URL("/mfa?next=/admin", origin));
  if (profile?.is_platform_admin) return NextResponse.redirect(new URL("/admin", origin));

  const { data: membership } = await supabase
    .from("tenant_members")
    .select("tenants(slug)")
    .eq("user_id", auth.user.id)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  const slug = (membership?.tenants as unknown as { slug: string } | null)?.slug;
  if (slug) return NextResponse.redirect(new URL(`/app/${slug}`, origin));
  return NextResponse.redirect(new URL("/no-access", origin));
}
