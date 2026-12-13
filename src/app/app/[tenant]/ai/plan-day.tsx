"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/forms/form-bits";
import { planDayAction, type DayPlanState } from "./actions";

/** "Plan my day": today's appointments, tasks and waiting leads, put in order by AI. */
export function PlanDayCard({ slug }: { slug: string }) {
  const [state, action] = useActionState<DayPlanState, FormData>(planDayAction, {});
  const [click, setClick] = useState(() => crypto.randomUUID());
  const p = state.plan;
  return (
    <div className="grid gap-3">
      {p && (
        <div className="grid gap-3 text-label">
          <p>{p.summary}</p>
          {p.steps.length > 0 && (
            <ol className="grid gap-1.5">
              {p.steps.map((s, i) => (
                <li key={i} className="grid grid-cols-[5.5rem_1fr] gap-2">
                  <span className="tabular-nums text-muted-foreground">{s.time || "Anytime"}</span>
                  <span>{s.href ? <Link href={s.href} className="text-info-ink underline underline-offset-4">{s.text}</Link> : s.text}</span>
                </li>
              ))}
            </ol>
          )}
          {p.warnings.length > 0 && (
            <ul className="grid gap-1 rounded-md border border-warning/40 bg-warning-subtle p-3">
              {p.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}
          {p.proposed > 0 && (
            <p>
              AI suggested {p.proposed === 1 ? "1 follow-up task" : `${p.proposed} follow-up tasks`}.{" "}
              <Link className="text-info-ink underline underline-offset-4" href={`/app/${slug}/ai/approvals`}>Review them</Link>
            </p>
          )}
        </div>
      )}
      <form action={(f) => { action(f); setClick(crypto.randomUUID()); }} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="click" value={click} />
        <SubmitButton variant="outline" pendingText="Planning…">{p ? "Plan again" : "Plan my day"}</SubmitButton>
        <span className="text-caption text-muted-foreground">About 1 credit</span>
      </form>
      <FormMessage state={{ error: state.error }} />
    </div>
  );
}
