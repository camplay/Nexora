import { Suspense } from "react";
import type { Metadata } from "next";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

async function SignInBody({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <>
      {error && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          That sign-in link has expired or was already used. Request a new one.
        </p>
      )}
      <SignInForm next={next} />
    </>
  );
}

export default function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 px-4">
      <div className="w-full max-w-sm rounded-xl border bg-background p-8 shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight">Sign in to Nexora</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">Use the email your account was invited with.</p>
        <Suspense fallback={<SignInForm />}>
          <SignInBody searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
