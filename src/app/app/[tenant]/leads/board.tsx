"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { GripVertical } from "lucide-react";
import { formatMoney } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { moveLeadAction } from "../contacts/actions";

export type BoardStage = { id: string; name: string; kind: "open" | "won" | "lost" };
export type BoardCard = {
  id: string;
  stageId: string;
  position: number;
  title: string;
  valueCents: number | null;
  service: string | null;
  contactId: string;
  contactName: string;
  assignee: string | null;
  age: string;
  /** The latest message the customer sent through the website form, if any. */
  message: string | null;
};

const selectClass =
  "h-8 w-full rounded-md border border-input bg-card px-2 text-caption shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25";

function sortCards(cards: BoardCard[]) {
  return [...cards].sort((a, b) => a.position - b.position);
}

/**
 * Pipeline board. Drag a card to another column (or within one) on a computer; on a phone,
 * or with a keyboard, use the "Move to" menu on each card. The change shows right away and
 * is saved in the background; if saving fails the card goes back and a message explains why.
 */
export function PipelineBoard({ slug, stages, cards: initial, canMove }: { slug: string; stages: BoardStage[]; cards: BoardCard[]; canMove: boolean }) {
  const [cards, setCards] = useState(initial);
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    // The server sent fresh data (after a save or navigation): start from it.
    setPrevInitial(initial);
    setCards(initial);
  }
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ stageId: string; index: number } | null>(null);
  const [status, setStatus] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [, startTransition] = useTransition();

  const byStage = new Map<string, BoardCard[]>(stages.map((s) => [s.id, []]));
  for (const c of sortCards(cards)) byStage.get(c.stageId)?.push(c);

  function move(cardId: string, stageId: string, index: number) {
    const card = cards.find((c) => c.id === cardId);
    if (!card) return;
    const column = (byStage.get(stageId) ?? []).filter((c) => c.id !== cardId);
    const clamped = Math.max(0, Math.min(index, column.length));
    const before = column[clamped - 1] ?? null;
    const after = column[clamped] ?? null;
    if (card.stageId === stageId) {
      const current = byStage.get(stageId)?.findIndex((c) => c.id === cardId) ?? -1;
      if (current === clamped) return;
    }
    // Same math as the server, so the card lands where it was dropped right away.
    const position =
      before && after ? (before.position + after.position) / 2 : before ? before.position + 1 : after ? after.position - 1 : 0;
    const previous = cards;
    setCards(cards.map((c) => (c.id === cardId ? { ...c, stageId, position } : c)));
    const stageName = stages.find((s) => s.id === stageId)?.name ?? "";
    setStatus({ tone: "info", text: `Moved “${card.title}” to ${stageName}.` });
    startTransition(async () => {
      const res = await moveLeadAction({ slug, leadId: cardId, stageId, beforeId: before?.id ?? null, afterId: after?.id ?? null });
      if (res?.error) {
        setCards(previous);
        setStatus({ tone: "error", text: `Couldn't move “${card.title}”: ${res.error}` });
      }
    });
  }

  function dropIndex(e: React.DragEvent<HTMLElement>, stageId: string) {
    const list = e.currentTarget.querySelectorAll<HTMLElement>("[data-card]");
    let index = 0;
    for (const el of list) {
      if (el.dataset.card === dragId) continue;
      const r = el.getBoundingClientRect();
      if (e.clientY > r.top + r.height / 2) index++;
    }
    return { stageId, index };
  }

  return (
    <div className="grid gap-3">
      <p role={status?.tone === "error" ? "alert" : "status"} className={cn("min-h-5 text-label", status?.tone === "error" ? "text-destructive" : "text-muted-foreground")}>
        {status?.text ?? (canMove ? "Drag cards between stages, or use “Move to” on a card." : "")}
      </p>
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        {stages.map((stage) => {
          const column = byStage.get(stage.id) ?? [];
          const total = column.reduce((sum, c) => sum + (c.valueCents ?? 0), 0);
          const isTarget = dropTarget?.stageId === stage.id;
          return (
            <section
              key={stage.id}
              aria-labelledby={`stage-${stage.id}`}
              className={cn(
                "flex w-[82vw] max-w-72 shrink-0 snap-start flex-col rounded-xl border bg-muted/40 sm:w-72",
                isTarget && dragId && "border-ring bg-muted",
              )}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                const t = dropIndex(e, stage.id);
                if (t.stageId !== dropTarget?.stageId || t.index !== dropTarget?.index) setDropTarget(t);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId) move(dragId, stage.id, dropIndex(e, stage.id).index);
                setDragId(null);
                setDropTarget(null);
              }}
            >
              <header className="flex items-baseline justify-between gap-2 px-3 pt-3 pb-2">
                <h2 id={`stage-${stage.id}`} className="text-label font-semibold">
                  {stage.name} <span className="font-normal text-muted-foreground">{column.length}</span>
                </h2>
                {total > 0 && <span className="text-caption tabular-nums text-muted-foreground">{formatMoney(total, { whole: true })}</span>}
              </header>
              {stage.kind !== "open" && <p className="px-3 pb-2 text-caption text-muted-foreground">Last 30 days</p>}
              <ol className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
                {column.map((c, i) => (
                  <li
                    key={c.id}
                    data-card={c.id}
                    draggable={canMove}
                    onDragStart={(e) => {
                      setDragId(c.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", c.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDropTarget(null);
                    }}
                    className={cn(
                      "group relative grid gap-1.5 rounded-lg border bg-card p-3 shadow-xs",
                      canMove && "cursor-grab active:cursor-grabbing",
                      dragId === c.id && "opacity-50",
                      isTarget && dragId && dragId !== c.id && dropTarget?.index === column.slice(0, i).filter((x) => x.id !== dragId).length && "before:absolute before:inset-x-1 before:-top-1.5 before:h-0.5 before:rounded before:bg-highlight",
                    )}
                  >
                    <div className="flex items-start gap-1.5">
                      {canMove && <GripVertical className="mt-0.5 size-4 shrink-0 text-muted-foreground/60 max-md:hidden" aria-hidden />}
                      <div className="min-w-0 flex-1">
                        <Link href={`/app/${slug}/contacts/${c.contactId}`} className="block font-medium break-words hover:underline" draggable={false}>
                          {c.contactName}
                        </Link>
                        <p className="text-label break-words text-muted-foreground">{c.title}</p>
                      </div>
                    </div>
                    {c.message && (
                      <p className="line-clamp-3 rounded-md bg-muted/60 px-2 py-1.5 text-caption break-words whitespace-pre-line" title={c.message}>
                        <span className="sr-only">Their message: </span>“{c.message}”
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                      {c.valueCents != null && <span className="font-medium tabular-nums text-foreground">{formatMoney(c.valueCents)}</span>}
                      {c.service && <span>{c.service}</span>}
                      <span>{c.age}</span>
                      {c.assignee && <span>· {c.assignee}</span>}
                    </div>
                    {canMove && (
                      <div>
                        <label htmlFor={`move-${c.id}`} className="sr-only">Move {c.contactName} to</label>
                        <select
                          id={`move-${c.id}`}
                          value=""
                          onChange={(e) => {
                            if (e.target.value) move(c.id, e.target.value, 0);
                          }}
                          className={selectClass}
                        >
                          <option value="">Move to…</option>
                          {stages.filter((s) => s.id !== c.stageId).map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </li>
                ))}
                {isTarget && dragId && dropTarget && dropTarget.index >= column.filter((c) => c.id !== dragId).length && (
                  <li aria-hidden className="h-0.5 rounded bg-highlight" />
                )}
                {column.length === 0 && !isTarget && <li className="px-1 py-4 text-center text-caption text-muted-foreground">No leads</li>}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}
