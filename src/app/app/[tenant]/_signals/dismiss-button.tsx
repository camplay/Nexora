"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { dismissSignalAction } from "./actions";

export function DismissSignalButton({ slug, signalKey, title }: { slug: string; signalKey: string; title: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button" variant="ghost" size="sm" disabled={pending}
      aria-label={`Not today: ${title}`}
      onClick={() => start(async () => { await dismissSignalAction(slug, signalKey); })}
    >
      {pending ? "Hiding…" : "Not today"}
    </Button>
  );
}
