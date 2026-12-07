import { Suspense } from "react";
import type { Metadata } from "next";
import { getCurrentProfile } from "@/server/auth/session";
import { previewInvitation } from "@/server/auth/invite-signup";
import { ROLE_LABELS } from "@/server/auth/roles";
import { SignInForm } from "@/app/(auth)/sign-in/sign-in-form";
import { AcceptForm, CreateAccountForm } from "./accept-form";

export const metadata: Metadata = { title: "Join your team on Nexora", robots: { index: false } };

async function InviteBody({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let invite: Awaited<ReturnType<typeof previewInvitation>>;
  try {
    invite = await previewInvitation(token);
  } catch {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">Invitations aren&apos;t switched on yet</h1>
        <p className="mt-2 text-sm text-muted-foreground">Nexora is still being set up. Please try this link again a little later.</p>
      </>
    );
  }
  const profile = await getCurrentProfile();

  if (!invite) {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">This invitation isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          It may have expired, been used already, or been replaced by a newer one. Ask whoever invited you to send a new link.
        </p>
      </>
    );
  }

  const heading = (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Join {invite.tenantName}</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        You&apos;ve been invited to join as {invite.role === "owner" || invite.role === "admin" ? "an" : "a"} {ROLE_LABELS[invite.role].toLowerCase()}.
      </p>
    </>
  );

  if (profile) {
    return (
      <>
        {heading}
        <p className="mb-4 text-sm">Signed in as {profile.email}.</p>
        <AcceptForm token={token} />
        <form action="/auth/sign-out" method="post" className="mt-4 text-center">
          <button type="submit" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            Not you? Sign out
          </button>
        </form>
      </>
    );
  }

  return (
    <>
      {heading}
      <CreateAccountForm token={token} email={invite.email} />
      <details className="mt-6 border-t pt-4">
        <summary className="cursor-pointer text-sm text-muted-foreground">Already have a Nexora account? Sign in</summary>
        <div className="mt-4">
          <SignInForm next={`/invite/${token}`} defaultEmail={invite.email} />
        </div>
      </details>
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
