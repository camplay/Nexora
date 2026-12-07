import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createUserClient } from "@/server/db/server";

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  is_platform_admin: boolean;
};

/** The verified signed-in user (checked with Supabase Auth, not just read from the cookie). */
export const getCurrentUser = cache(async () => {
  const supabase = await createUserClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
});

export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createUserClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, email, full_name, is_platform_admin")
    .eq("id", user.id)
    .single();
  return (data as Profile | null) ?? null;
});

export async function requireProfile(next?: string): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) redirect(`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return profile;
}

/** Platform admin gate. The flag is read from the database on every request. */
export async function requirePlatformAdmin(): Promise<Profile> {
  const profile = await requireProfile("/admin");
  if (!profile.is_platform_admin) redirect("/");
  return profile;
}
