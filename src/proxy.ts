import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * Runs before every matched request:
 *  1. Refreshes the Supabase session cookie so Server Components see a valid session.
 *  2. Sends signed-out visitors on /admin or /app to sign in.
 *  3. Hostname routing: a request for any host that is not the Nexora app itself is a
 *     client website, so it is rewritten to /sites/<host>/<path> (see src/app/sites).
 * Authorization is NOT decided here; pages and actions check it on the server, and RLS
 * checks it again in the database.
 */
export async function proxy(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  // The website contact form and booking widget call the app's own endpoints from every client domain.
  const p = request.nextUrl.pathname;
  if (p === "/api/site-form" || p === "/api/site-view" || p === "/api/booking" || p.startsWith("/api/booking/")) return NextResponse.next();
  if (host && !isPlatformHost(host)) {
    const url = request.nextUrl.clone();
    url.pathname = `/sites/${host}${request.nextUrl.pathname === "/" ? "" : request.nextUrl.pathname}`;
    return NextResponse.rewrite(url);
  }

  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isDemo = path.startsWith("/app/ridgeline") && process.env.VERCEL_ENV !== "production";
  if (!data.user && !isDemo && (path.startsWith("/admin") || path.startsWith("/app/") || path.startsWith("/preview/") || path.startsWith("/editor-frame/"))) {
    const signIn = request.nextUrl.clone();
    signIn.pathname = "/sign-in";
    signIn.search = `?next=${encodeURIComponent(path)}`;
    return NextResponse.redirect(signIn);
  }
  return response;
}

/** Hosts that serve the Nexora app (dashboard, admin, marketing) rather than a client site. */
function isPlatformHost(host: string) {
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".vercel.app")) return true;
  const configured = [process.env.NEXT_PUBLIC_SITE_URL, ...(process.env.PLATFORM_HOSTS ?? "").split(",")]
    .map((v) => (v ?? "").trim().replace(/^https?:\/\//, "").split(/[/:]/)[0].toLowerCase())
    .filter(Boolean);
  return configured.includes(host);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|brand/|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
