import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { io } from "next/cache";
import { publicEnv } from "@/env";

/**
 * Supabase client that acts as the signed-in user. Row Level Security applies to every
 * query made with it. This is the default client for pages, Server Actions and routes.
 */
export async function createUserClient() {
  const cookieStore = await cookies();
  // supabase-js reads the clock (token expiry). Tell Next.js this is request-time work so
  // it is never evaluated while prerendering (Cache Components).
  await io();
  return createServerClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only. The proxy refreshes
          // the session cookie on every request, so this is safe to ignore.
        }
      },
    },
  });
}
