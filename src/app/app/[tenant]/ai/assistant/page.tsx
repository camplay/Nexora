import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquareText } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { roleAtLeast } from "@/server/auth/roles";
import { formatCredits } from "@/server/ai/credits";
import { aiConfigured, getAiBalance } from "@/server/services/ai";
import * as aiAssistant from "@/server/services/ai-assistant";
import { AiTabs, AskForm, DeleteChatButton } from "../forms";
import { DemoPlaceholder, STATUS_LABEL, aiPageContext } from "../shared";

export const metadata: Metadata = { title: "AI assistant" };

// Asking runs one or two AI requests (up to 50 seconds each).
export const maxDuration = 120;

const EXAMPLES = [
  "Which leads haven't heard from us in a week?",
  "What's on the calendar tomorrow?",
  "Summarize this week's new leads.",
  "Who should I follow up with today?",
];

export default async function AiAssistantPage({ params, searchParams }: PageProps<"/app/[tenant]/ai/assistant">) {
  const { tenant: slug } = await params;
  const sp = await searchParams;
  const ctx = await aiPageContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const threadParam = typeof sp.t === "string" ? sp.t : null;
  const [threads, balance] = await Promise.all([aiAssistant.listThreads(ctx.tenant.id), getAiBalance(ctx.tenant.id)]);
  const current = threads.find((t) => t.id === threadParam) ?? null;
  const messages = current ? await aiAssistant.listChatMessages(ctx.tenant.id, current.id) : [];
  const actions = await aiAssistant.actionsById(ctx.tenant.id, messages.flatMap((m) => m.action_ids));
  const ready = aiConfigured() && (balance?.enabled ?? false);
  const tz = ctx.tenant.timezone;

  return (
    <PageContainer>
      <PageHeader
        title="AI"
        description={`Ask about your customers, leads, appointments and texts. Answers use only what you can see in Nexora${roleAtLeast(ctx.role, "staff") ? ", and anything it suggests doing waits for a person" : ""}.`}
      />
      <AiTabs />
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <nav aria-label="Your chats" className="grid content-start gap-1">
          <Link
            href={`/app/${slug}/ai/assistant`}
            className={cn("rounded-md px-3 py-2 text-label font-medium hover:bg-muted", !current && "bg-muted")}
          >
            New chat
          </Link>
          {threads.map((t) => (
            <Link
              key={t.id}
              href={`/app/${slug}/ai/assistant?t=${t.id}`}
              aria-current={current?.id === t.id ? "page" : undefined}
              className={cn("truncate rounded-md px-3 py-2 text-label hover:bg-muted", current?.id === t.id && "bg-muted font-medium")}
            >
              {t.title}
            </Link>
          ))}
          <p className="mt-2 px-3 text-caption text-muted-foreground">Chats are private to you and kept for 180 days.</p>
        </nav>

        <section aria-label="Chat" className="grid min-w-0 content-start gap-4">
          {!ready && (
            <p className="rounded-lg border bg-muted/50 px-4 py-3 text-label text-muted-foreground">
              {!aiConfigured() ? "AI isn't connected on Nexora yet, so the assistant can't answer." : "AI is switched off for your business."}
            </p>
          )}
          {messages.length === 0 ? (
            <EmptyState
              icon={MessageSquareText}
              title="Ask your business anything"
              description={<>For example: {EXAMPLES.map((e, i) => <span key={e}>{i ? " · " : ""}“{e}”</span>)}</>}
            />
          ) : (
            <ol className="grid gap-4">
              {messages.map((m) => (
                <li key={m.id} className={cn("grid gap-2 rounded-xl border p-4", m.role === "user" ? "bg-muted/40" : "bg-card shadow-xs")}>
                  <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                    {m.role === "assistant" ? <StatusBadge tone="active">AI</StatusBadge> : <span className="font-medium text-foreground">You</span>}
                    {formatDateTime(m.created_at, tz)}
                    {m.role === "assistant" && m.credit_units > 0 && <span>· {formatCredits(m.credit_units)} credits</span>}
                  </p>
                  <p className="whitespace-pre-wrap break-words text-body">{m.body}</p>
                  {m.links.length > 0 && (
                    <ul className="flex flex-wrap gap-2">
                      {m.links.map((l) => (
                        <li key={l.href + l.label}>
                          <Link className="inline-flex rounded-full border px-2.5 py-0.5 text-caption text-info-ink hover:bg-muted" href={l.href}>{l.label}</Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {m.action_ids.length > 0 && (
                    <div className="grid gap-1 border-t pt-2">
                      <p className="text-caption text-muted-foreground">Suggested actions</p>
                      {m.action_ids.map((id) => {
                        const a = actions.get(id);
                        if (!a) return null;
                        const s = STATUS_LABEL[a.status as keyof typeof STATUS_LABEL];
                        return (
                          <p key={id} className="flex flex-wrap items-center gap-2 text-label">
                            <StatusBadge tone={s?.tone ?? "neutral"}>{s?.label ?? a.status}</StatusBadge>
                            {a.summary}
                          </p>
                        );
                      })}
                      <Link className="text-caption text-info-ink underline-offset-4 hover:underline" href={`/app/${slug}/ai`}>Review suggestions and approvals</Link>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
          <AskForm slug={slug} thread={current?.id} disabled={!ready} />
          {current && <div><DeleteChatButton slug={slug} thread={current.id} /></div>}
        </section>
      </div>
    </PageContainer>
  );
}
