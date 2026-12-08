"use client";

import { useEffect } from "react";

/** Last-resort error screen. Plain on purpose: it can appear on client websites too. */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="max-w-sm text-center">
        <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">Please try again in a moment.</p>
        <button type="button" onClick={reset} className="mt-6 text-sm underline underline-offset-4">Try again</button>
      </div>
    </main>
  );
}
