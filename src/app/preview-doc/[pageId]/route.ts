import { z } from "zod";
import { getCurrentProfile } from "@/server/auth/session";
import { createUserClient } from "@/server/db/server";
import { prepareCustomDocument } from "@/site-engine/custom-document";

/**
 * Nexora staff only: shows a page's draft custom design before it is published. The page
 * is read with the signed-in user's own database access, so RLS applies as well.
 */
export async function GET(_request: Request, { params }: RouteContext<"/preview-doc/[pageId]">) {
  const notFound = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  const { pageId } = await params;
  if (!z.uuid().safeParse(pageId).success) return notFound();
  const profile = await getCurrentProfile();
  if (!profile?.is_platform_admin) return notFound();
  const supabase = await createUserClient();
  const { data } = await supabase.from("pages").select("site_id, path, custom_html").eq("id", pageId).maybeSingle();
  if (!data?.custom_html) return notFound();
  const html = prepareCustomDocument(data.custom_html as string, { siteId: data.site_id as string, path: data.path as string, phone: null, preview: true });
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
  });
}
