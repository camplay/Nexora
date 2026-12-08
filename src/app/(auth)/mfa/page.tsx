import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireProfile } from "@/server/auth/session";
import { createUserClient } from "@/server/db/server";
import { CodeForm, EnrollForm } from "./mfa-forms";

export const metadata: Metadata = { title: "Two-step sign-in" };

async function MfaBody({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  await requireProfile("/mfa");
  const supabase = await createUserClient();
  const [{ data: factors }, { data: aal }] = await Promise.all([
    supabase.auth.mfa.listFactors(),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  const factor = factors?.totp?.find((f) => f.status === "verified");

  if (factor && aal?.currentLevel === "aal2") {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">Two-step sign-in is on</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">Each new sign-in asks for a code from your authenticator app.</p>
        <Link href={next ?? "/continue"} className="text-sm underline underline-offset-4">Continue</Link>
      </>
    );
  }
  if (factor) {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">Enter your code</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">Open your authenticator app and enter the 6-digit code for Nexora.</p>
        <CodeForm factorId={factor.id} next={next} />
      </>
    );
  }
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Turn on two-step sign-in</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">After your password, Nexora will ask for a code from an app on your phone, so a stolen password alone can&apos;t get in.</p>
      <EnrollForm next={next} />
    </>
  );
}

export default function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 px-4">
      <div className="w-full max-w-sm rounded-xl border bg-background p-8 shadow-sm">
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
          <MfaBody searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
