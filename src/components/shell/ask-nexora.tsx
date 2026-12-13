"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUp, Loader2, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { FOCUS_LABELS, focusFromLocation, type AskFocus } from "@/lib/ask-focus";
import { cn } from "@/lib/utils";
import { AI_STATUS_TEXT, creditHint, formatCredits } from "@/server/ai/credits";
import { useWorkspaceStatus } from "./workspace-status";

/**
 * "Ask Nexora": the assistant in a side panel on every business screen. It knows which record
 * is on screen (a customer, a conversation, an appointment) and sends it along, so questions
 * like "what's the latest with them?" just work. Answers are saved as an ordinary AI chat.
 */

type Turn =
  | { role: "user"; body: string; focus: AskFocus | null }
  | {
      role: "assistant";
      body: string;
      links: { label: string; href: string }[];
      actions: { id: string; summary: string; status: string }[];
      credits: number;
    }
  | { role: "error"; body: string };

type AskApi = { open: (question?: string) => void };
const AskContext = React.createContext<AskApi | null>(null);

/** Null outside a business workspace (admin, design preview). */
export function useAskNexora() {
  return React.useContext(AskContext);
}

/** FEATURES.assistant.typicalCredits (kept here so the panel doesn't load server code). */
const QUESTION_CREDITS = 15;

const EXAMPLES = ["Who should I follow up with today?", "What's on the calendar tomorrow?", "Which leads haven't heard from us in a week?"];
const FOCUS_EXAMPLES: Record<AskFocus["kind"], string> = {
  contact: "What's the latest with this customer, and what should I do next?",
  conversation: "Summarize this conversation and suggest a reply.",
  appointment: "What should I know before this appointment?",
};

export function AskNexoraProvider({ slug, children }: { slug: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [thread, setThread] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [focus, setFocus] = React.useState<AskFocus | null>(null);
  const [useFocus, setUseFocus] = React.useState(true);
  const pathname = usePathname();
  const status = useWorkspaceStatus();
  const endRef = React.useRef<HTMLDivElement>(null);
  const pending = React.useRef<string | null>(null);

  const ask = React.useCallback(
    async (raw: string) => {
      const question = raw.trim();
      if (!question || busy) return;
      const sentFocus = useFocus ? focus : null;
      setTurns((t) => [...t, { role: "user", body: question, focus: sentFocus }]);
      setDraft("");
      setBusy(true);
      try {
        const res = await fetch("/api/ai/ask", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ slug, question, thread, click: crypto.randomUUID(), focus: sentFocus }),
        });
        const data = await res.json().catch(() => ({ error: "Something went wrong. Please try again." }));
        if (!res.ok || data.error) {
          setTurns((t) => [...t, { role: "error", body: String(data.error ?? "Something went wrong. Please try again.") }]);
        } else {
          setThread(data.threadId);
          setTurns((t) => [...t, { role: "assistant", body: data.answer, links: data.links ?? [], actions: data.actions ?? [], credits: Number(data.credits ?? 0) }]);
          if (data.actions?.length) status?.refresh();
        }
      } catch {
        setTurns((t) => [...t, { role: "error", body: "Couldn't reach Nexora. Check your connection and try again." }]);
      } finally {
        setBusy(false);
      }
    },
    [busy, focus, slug, status, thread, useFocus],
  );

  const api = React.useMemo<AskApi>(
    () => ({
      open: (question) => {
        setFocus(focusFromLocation(window.location.pathname, window.location.search));
        setUseFocus(true);
        setOpen(true);
        if (question?.trim()) pending.current = question;
      },
    }),
    [],
  );

  // A question handed over from ⌘K is sent once the panel has picked up the screen's record.
  React.useEffect(() => {
    if (open && pending.current) {
      const q = pending.current;
      pending.current = null;
      void ask(q);
    }
  }, [open, ask]);

  // The record follows navigation while the panel is open (e.g. clicking a link in an answer).
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the location is outside React
    setFocus(focusFromLocation(pathname, window.location.search));
  }, [pathname]);

  React.useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, busy]);

  const reset = () => {
    setTurns([]);
    setThread(null);
    setDraft("");
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void ask(draft);
    }
  };
  const ai = status?.counts?.ai ?? null;
  const blocked = !!ai && ai.state !== "ready";
  const examples = focus && useFocus ? [FOCUS_EXAMPLES[focus.kind], ...EXAMPLES.slice(0, 2)] : EXAMPLES;

  return (
    <AskContext.Provider value={api}>
      {children}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
          <div className="flex items-center gap-2 border-b px-4 py-3 pr-12">
            <Sparkles className="size-4 text-highlight" aria-hidden />
            <SheetTitle className="text-body font-semibold">Ask Nexora</SheetTitle>
            {turns.length > 0 && (
              <Button variant="ghost" size="sm" className="ml-auto" onClick={reset}>
                <Plus className="size-4" aria-hidden /> New chat
              </Button>
            )}
          </div>
          <SheetDescription className="sr-only">Ask about your customers, leads, appointments and texts.</SheetDescription>

          <div className="flex-1 overflow-y-auto px-4 py-4" aria-live="polite">
            {turns.length === 0 ? (
              <div className="grid gap-3">
                <p className="text-label text-muted-foreground">
                  Ask about your customers, leads, appointments and texts. Answers use only what you can see in Nexora, and anything AI suggests doing waits for a person.
                </p>
                <ul className="grid gap-2">
                  {examples.map((e) => (
                    <li key={e}>
                      <button
                        type="button"
                        onClick={() => void ask(e)}
                        disabled={blocked}
                        className="w-full disabled:opacity-60 rounded-lg border px-3 py-2 text-left text-label transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none"
                      >
                        {e}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <ol className="grid gap-3">
                {turns.map((t, i) => (
                  <li key={i} className={cn("grid gap-2 rounded-xl p-3", t.role === "user" ? "ml-8 bg-muted/60" : t.role === "error" ? "border border-destructive/30 bg-destructive-subtle" : "border bg-card shadow-xs")}>
                    {t.role === "user" && (
                      <>
                        <p className="whitespace-pre-wrap break-words text-body">{t.body}</p>
                        {t.focus && <p className="text-caption text-muted-foreground">About {FOCUS_LABELS[t.focus.kind]}</p>}
                      </>
                    )}
                    {t.role === "error" && <p className="text-label">{t.body}</p>}
                    {t.role === "assistant" && (
                      <>
                        <p className="whitespace-pre-wrap break-words text-body">{t.body}</p>
                        {t.links.length > 0 && (
                          <ul className="flex flex-wrap gap-1.5">
                            {t.links.map((l) => (
                              <li key={l.href + l.label}>
                                <Link href={l.href} className="inline-flex rounded-full border px-2.5 py-0.5 text-caption text-info-ink hover:bg-muted">{l.label}</Link>
                              </li>
                            ))}
                          </ul>
                        )}
                        {t.actions.length > 0 && (
                          <div className="grid gap-1.5 border-t pt-2">
                            <p className="text-caption text-muted-foreground">Suggested</p>
                            {t.actions.map((a) => (
                              <p key={a.id} className="flex flex-wrap items-center gap-2 text-label">
                                <StatusBadge tone={a.status === "proposed" ? "warning" : a.status === "succeeded" ? "success" : "neutral"}>
                                  {a.status === "proposed" ? "Waiting" : a.status === "succeeded" ? "Done" : a.status}
                                </StatusBadge>
                                {a.summary}
                              </p>
                            ))}
                            <Link href={`/app/${slug}/ai/approvals`} className="text-caption text-info-ink underline-offset-4 hover:underline">Review and approve</Link>
                          </div>
                        )}
                        {t.credits > 0 && <p className="text-caption text-muted-foreground">{formatCredits(t.credits)} credits</p>}
                      </>
                    )}
                  </li>
                ))}
                {busy && (
                  <li className="flex items-center gap-2 px-1 text-label text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden /> Looking through your records…
                  </li>
                )}
              </ol>
            )}
            <div ref={endRef} />
          </div>

          <form
            className="grid gap-2 border-t px-4 py-3"
            aria-describedby="ask-nexora-cost"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(draft);
            }}
          >
            {focus && (
              <label className="flex items-center gap-2 text-caption text-muted-foreground">
                <input type="checkbox" checked={useFocus} onChange={(e) => setUseFocus(e.target.checked)} className="size-3.5 accent-primary" />
                Include {FOCUS_LABELS[focus.kind]}
              </label>
            )}
            <div className="flex items-end gap-2">
              <label htmlFor="ask-nexora-input" className="sr-only">Your question</label>
              <Textarea
                id="ask-nexora-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Ask a question"
                maxLength={2000}
                rows={2}
                className="max-h-40 min-h-11 flex-1 resize-none"
                autoFocus
              />
              <Button type="submit" size="icon" disabled={busy || blocked || !draft.trim()} aria-label="Ask">
                {busy ? <Loader2 className="animate-spin" /> : <ArrowUp />}
              </Button>
            </div>
            <p id="ask-nexora-cost" className={cn("text-caption", blocked ? "text-foreground" : "text-muted-foreground")}>
              {blocked
                ? AI_STATUS_TEXT[ai!.state as Exclude<typeof ai.state, "ready">]
                : `${creditHint(QUESTION_CREDITS)} a question, a little more when it looks things up.${ai ? ` ${formatCredits(ai.units)} credits left.` : ""}`}
            </p>
            {thread && (
              <Link href={`/app/${slug}/ai/assistant?t=${thread}`} className="text-caption text-info-ink underline-offset-4 hover:underline" onClick={() => setOpen(false)}>
                Open this chat in AI
              </Link>
            )}
          </form>
        </SheetContent>
      </Sheet>
    </AskContext.Provider>
  );
}

/** Top bar button. */
export function AskNexoraButton() {
  const ask = useAskNexora();
  if (!ask) return null;
  return (
    <Button variant="outline" size="sm" onClick={() => ask.open()} className="gap-1.5" aria-label="Ask Nexora">
      <Sparkles className="size-4 text-highlight" aria-hidden />
      <span className="max-sm:sr-only">Ask</span>
    </Button>
  );
}

/** A row of starter questions that open the panel (Command Center home). */
export function AskNexoraPrompts({ questions }: { questions: string[] }) {
  const ask = useAskNexora();
  if (!ask) return null;
  return (
    <div className="grid gap-2">
      <Button variant="outline" className="h-auto justify-start gap-2 py-2.5 text-left font-normal text-muted-foreground" onClick={() => ask.open()}>
        <Sparkles className="size-4 shrink-0 text-highlight" aria-hidden /> Ask Nexora about your business…
      </Button>
      <ul className="flex flex-wrap gap-1.5">
        {questions.map((q) => (
          <li key={q}>
            <button
              type="button"
              onClick={() => ask.open(q)}
              className="rounded-full border px-2.5 py-1 text-caption transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none"
            >
              {q}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
