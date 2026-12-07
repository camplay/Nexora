import { Suspense } from "react";
import type { Metadata } from "next";
import { getCurrentProfile } from "@/server/auth/session";
import { SignInForm } from "@/app/(auth)/sign-in/sign-in-form";
import { AcceptForm } from "./accept-form";

export const metadata: Metadata = { title: "Join your team on Nexora", robots: { index: false } };

async function InviteBody({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const profile = await getCurrentProfile();
  if (!profile) {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">You&apos;re invited to Nexora</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">
          Enter the email address this invitation was sent to. We&apos;ll email you a link to finish signing in.
        </p>
        <SignInForm next={`/invite/${token}`} allowCreate />
      </>
    );
  }
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Join your team</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">You&apos;re signed in as {profile.email}.</p>
      <AcceptForm token={token} />
      <form action="/auth/sign-out" method="post" className="mt-4 text-center">
        <button type="submit" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          Not you? Sign out
        </button>
      </form>
    </>
  );
}

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 px-4">
      <div className="w-full max-w-sm rounded-xl border bg-background p-8 shadow-sm">
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
          <InviteBody params={params} />
        </Suspense>
      </div>
    </main>
  );
}
