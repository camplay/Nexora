"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { createUserClient } from "@/server/db/server";
import { safeRedirectPath } from "@/lib/safe-redirect";

export type EnrollResult = { error?: string; factorId?: string; qrCode?: string; secret?: string };
export type CodeState = { error?: string };

/** Starts setting up an authenticator app. Clears any half-finished setup first. */
export async function startEnrollment(): Promise<EnrollResult> {
  const supabase = await createUserClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return { error: "Please sign in again." };
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
  if (error || !data) return { error: "We couldn't start the setup. Please try again in a minute." };
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

const codeSchema = z.object({
  factorId: z.string().uuid(),
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from your app."),
});

/** Checks a code from the app. Success upgrades this session to the second step. */
export async function verifyCode(_: CodeState, form: FormData): Promise<CodeState> {
  const parsed = codeSchema.safeParse({ factorId: form.get("factorId"), code: form.get("code") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createUserClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: parsed.data.factorId, code: parsed.data.code });
  if (error) return { error: "That code didn't work. Codes change every 30 seconds; try the newest one." };
  redirect(safeRedirectPath(form.get("next")));
}
