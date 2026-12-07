"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { errorMessage } from "@/server/actions";
import { createAccountForInvitation } from "@/server/auth/invite-signup";
import { createUserClient } from "@/server/db/server";
import { acceptInvitation } from "@/server/services/invitations";

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);

/** Signed-in user accepts the invitation. */
export async function acceptInviteAction(_: ActionState, form: FormData): Promise<ActionState> {
  const token = tokenSchema.safeParse(form.get("token"));
  if (!token.success) return { error: "This invitation link is not valid." };
  let slug: string;
  try {
    slug = await acceptInvitation(token.data);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(`/app/${slug}`);
}

const newAccountSchema = z.object({
  token: tokenSchema,
  fullName: z.string().trim().min(1, "Enter your name.").max(120),
  password: z.string().min(10, "Use at least 10 characters.").max(72),
});

/** New user: create the account from the invitation, sign in, and join the business. */
export async function createAccountAndAcceptAction(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = newAccountSchema.safeParse({
    token: form.get("token"),
    fullName: form.get("fullName"),
    password: form.get("password"),
  });
  if (!parsed.success) {
    const fe: Record<string, string> = {};
    for (const i of parsed.error.issues) fe[String(i.path[0])] ??= i.message;
    return { error: fe.token ? "This invitation link is not valid." : "Check the highlighted fields.", fieldErrors: fe };
  }
  const { token, fullName, password } = parsed.data;

  const created = await createAccountForInvitation(token, password, fullName);
  if (!created.ok) {
    if (created.reason === "exists") return { error: "You already have a Nexora account. Sign in below to accept this invitation." };
    if (created.reason === "invalid") return { error: "This invitation is no longer valid. Ask for a new one." };
    return { error: "We couldn't create your account. Please try again." };
  }

  const supabase = await createUserClient();
  const { error } = await supabase.auth.signInWithPassword({ email: created.email, password });
  if (error) return { error: "Your account was created, but signing in failed. Sign in below to continue." };

  let slug: string;
  try {
    slug = await acceptInvitation(token);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(`/app/${slug}`);
}
