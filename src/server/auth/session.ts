import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createUserClient } from "@/server/db/server";

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  is_platform_admin: boolean;
  /** A platform admin who set up an authenticator app but hasn't entered a code this session. */
  needs_mfa: boolean;
};

/** Whether the user has a verified authenticator app, and whether this session used it. */
export const getMfaStatus = cache(async () => {
  const supabase = await createUserClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return {
    enrolled: data?.nextLevel === "aal2",
    verified: data?.currentLevel === "aal2",
  };
});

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
  if (!data) return null;
  const profile = { ...(data as Omit<Profile, "needs_mfa">), needs_mfa: false };
  // The database refuses admin powers until the code is entered (app.is_platform_admin),
  // so the app treats the session the same way.
  if (profile.is_platform_admin) {
    const mfa = await getMfaStatus();
    if (mfa.enrolled && !mfa.verified) return { ...profile, is_platform_admin: false, needs_mfa: true };
  }
  return profile;
});

export async function requireProfile(next?: string): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) redirect(`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return profile;
}

/** Platform admin gate. The flag is read from the database on every request. */
export async function requirePlatformAdmin(): Promise<Profile> {
  const profile = await requireProfile("/admin");
  if (profile.needs_mfa) redirect("/mfa?next=/admin");
  if (!profile.is_platform_admin) redirect("/");
  return profile;
}
