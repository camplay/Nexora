"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { createUserClient } from "@/server/db/server";
import { publicEnv } from "@/env";

export type AuthFormState = { error?: string; message?: string };

const safeNext = (next: unknown) =>
  typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/continue";

const passwordSchema = z.object({
  email: z.email("Enter a valid email.").trim().toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export async function signInWithPassword(_: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = passwordSchema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createUserClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "That email and password don't match. Try again or use a sign-in link." };
  redirect(safeNext(form.get("next")));
}

const linkSchema = z.object({ email: z.email("Enter a valid email.").trim().toLowerCase() });

/**
 * Emails a one-time sign-in link. Accounts are only created from an invitation link
 * (allowCreate is true only on /invite), so strangers cannot sign themselves up.
 */
export async function sendMagicLink(_: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = linkSchema.safeParse({ email: form.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const allowCreate = form.get("allowCreate") === "1";
  const next = safeNext(form.get("next"));
  const supabase = await createUserClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      shouldCreateUser: allowCreate,
      emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  // Same message whether or not the account exists, so emails can't be probed.
  if (error && !/signups not allowed|user not found/i.test(error.message)) {
    return { error: "We couldn't send the link right now. Please try again in a minute." };
  }
  return { message: "Check your email for a sign-in link, and open it in this same browser." };
}
