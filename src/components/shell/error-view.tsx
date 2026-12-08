"use client";

import { useEffect } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageContainer } from "./page-header";

/** Shown inside the app shell when a screen fails to load, with a way to try again. */
export function ErrorView({ error, reset, homeHref }: { error: Error & { digest?: string }; reset: () => void; homeHref: string }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <PageContainer>
      <EmptyState
        title="This page didn't load"
        description={
          <>
            Something went wrong on our side. Your data is safe. Try again, or go back to the overview.
            {error.digest && <span className="mt-2 block font-mono text-caption">Reference: {error.digest}</span>}
          </>
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={reset}><RotateCw /> Try again</Button>
            <Button variant="outline" asChild><a href={homeHref}>Go to overview</a></Button>
          </div>
        }
      />
    </PageContainer>
  );
}
