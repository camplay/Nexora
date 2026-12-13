import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, MessageSquare, Plus, Settings2 } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, formatPhone, normalizePhone } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { twilioConfigured } from "@/server/integrations/twilio";
import * as messaging from "@/server/services/messaging";
import { aiConfigured } from "@/server/services/ai";
import { NewTextForm, ReplyForm } from "./forms";
import { InlineActions } from "../ai/shared";

// "Draft with AI" runs one AI request.
export const maxDuration = 60;

export const metadata: Metadata = { title: "Conversations" };

const KIND_LABEL: Record<string, string> = {
  confirmation: "Booking confirmation",
  reminder: "Reminder",
  change: "Booking change",
  owner_alert: "Alert",
  auto_reply: "Automatic reply",
};
const BLOCKED: Record<string, string> = {
  "texting not set up": "not sent: texting isn't switched on",
  "opted out": "not sent: they replied STOP",
  "no consent": "not sent: they haven't agreed to texts",
  "monthly limit reached": "not sent: monthly limit reached",
  "too many texts to this number": "not sent: too many texts this hour",
  "business not active": "not sent: account paused",
};

function statusLine(m: messaging.MessageRow) {
  if (m.direction === "inbound") return null;
  switch (m.status) {
    case "simulated": return "Test mode, not sent";
    case "blocked": return BLOCKED[m.error_code ?? ""] ?? "Not sent";
    case "failed":
    case "undelivered": return `Didn't arrive${m.error_code ? ` (error ${m.error_code})` : ""}`;
    case "delivered": return "Delivered";
    case "sent": return "Sent";
    default: return "Sending…";
  }
}

export default async function ConversationsPage({ params, searchParams }: PageProps<"/app/[tenant]/conversations">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) return <SectionPlaceholder segment="conversations" plannedFeatures={["two-way SMS inbox", "email history", "automated notification settings"]} />;
  const sp = await searchParams;
  const tz = ctx.tenant.timezone;
  const base = `/app/${slug}/conversations`;
  const canSend = roleAtLeast(ctx.role, "staff") && ctx.canWrite;
  const isAdmin = roleAtLeast(ctx.role, "admin");
  const aiDraft = canSend && aiConfigured();

  const [account, conversations] = await Promise.all([messaging.getAccount(ctx.tenant.id), messaging.listConversations(ctx.tenant.id)]);
  let selectedId = typeof sp.c === "string" && /^[0-9a-f-]{36}$/i.test(sp.c) ? sp.c : null;
  const phoneParam = typeof sp.phone === "string" ? normalizePhone(sp.phone) : null;
  if (!selectedId && phoneParam) selectedId = await messaging.findConversationByPhone(ctx.tenant.id, phoneParam);
  const composing = !selectedId && (sp.new === "1" || !!phoneParam);
  const selected = selectedId ? conversations.find((c) => c.id === selectedId) ?? (await messaging.getConversation(ctx.tenant.id, selectedId)) : null;
  const messages = selected ? await messaging.listMessages(ctx.tenant.id, selected.id) : [];
  if (selected && selected.unread_count > 0 && canSend) await messaging.markRead(ctx.tenant.id, selected.id);

  const live = account?.status === "active" && twilioConfigured();
  const now = new Date();
  const title = (c: { phone: string; contact: { name: string } | null }) =>
    c.phone === account?.owner_alert_phone ? "Your alerts" : c.contact?.name ?? formatPhone(c.phone);

  const banner = !account || account.status !== "active" ? (
    <p className="mb-4 rounded-lg border bg-muted/40 px-4 py-3 text-label">
      <strong>Texting isn’t switched on yet.</strong> Your business needs its own registered texting number. Nexora sets this up for you; until then texts are saved here but not sent.
    </p>
  ) : !twilioConfigured() ? (
    <p className="mb-4 rounded-lg border bg-muted/40 px-4 py-3 text-label">
      <strong>Test mode.</strong> Texts are saved here but not sent until Nexora’s Twilio connection is added.
    </p>
  ) : null;

  const list = (
    <Card className={cn("min-w-0 gap-0 overflow-hidden py-0", (selected || composing) && "hidden lg:block")}>
      {conversations.length === 0 ? (
        <p className="p-4 text-label text-muted-foreground">No conversations yet.</p>
      ) : (
        <ul className="divide-y">
          {conversations.map((c) => (
            <li key={c.id}>
              <Link
                href={`${base}?c=${c.id}`}
                aria-current={c.id === selected?.id ? "page" : undefined}
                className="grid gap-0.5 px-4 py-3 transition-colors hover:bg-muted/50 aria-[current=page]:bg-muted"
              >
                <span className="flex items-center gap-2">
                  <span className={cn("min-w-0 flex-1 truncate", c.unread_count > 0 ? "font-semibold" : "font-medium")}>{title(c)}</span>
                  {c.unread_count > 0 && <StatusBadge tone="active">{c.unread_count} new</StatusBadge>}
                </span>
                <span className="truncate text-caption text-muted-foreground">{c.last_message_preview ?? "No messages"}</span>
                <span className="text-caption text-muted-foreground">{formatDateTime(c.last_message_at, tz, now)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );

  return (
    <PageContainer>
      <PageHeader
        title="Conversations"
        description={account?.phone_number ? `Texts with your customers on ${formatPhone(account.phone_number)}.` : "Texts with your customers."}
        actions={
          <>
            {canSend && <Button asChild><Link href={`${base}?new=1`}><Plus className="size-4" aria-hidden /> New text</Link></Button>}
            {isAdmin && <Button asChild variant="outline"><Link href={`${base}/settings`}><Settings2 className="size-4" aria-hidden /> Texting settings</Link></Button>}
          </>
        }
      />
      {banner}
      {conversations.length === 0 && !composing ? (
        <EmptyState
          icon={MessageSquare}
          title="No texts yet"
          description={live ? "When customers text your number, or you text them, the conversation shows up here." : "Once texting is switched on, customer texts and booking confirmations show up here."}
          action={canSend ? <Button asChild variant="outline"><Link href={`${base}?new=1`}>Send a text</Link></Button> : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
          {list}
          {composing ? (
            <Card className="p-4">
              <Button asChild variant="ghost" className="w-fit lg:hidden"><Link href={base}><ArrowLeft className="size-4" aria-hidden /> All conversations</Link></Button>
              <h2 className="text-heading">New text</h2>
              <p className="text-label text-muted-foreground">You can text people who agreed to texts when booking, or who texted you first.</p>
              <NewTextForm slug={slug} defaultPhone={phoneParam ? formatPhone(phoneParam) : undefined} />
            </Card>
          ) : selected ? (
            <div className="grid min-w-0 content-start gap-4">
            {selected.contact && (
              <Suspense fallback={null}>
                <InlineActions ctx={ctx} contactId={selected.contact.id} title="AI suggestions for this customer" />
              </Suspense>
            )}
            <Card className="min-w-0 gap-0 py-0">
              <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
                <Button asChild variant="ghost" size="icon" className="lg:hidden"><Link href={base} aria-label="All conversations"><ArrowLeft className="size-4" aria-hidden /></Link></Button>
                <h2 className="min-w-0 flex-1 truncate text-heading">{title(selected)}</h2>
                <span className="text-label text-muted-foreground">{formatPhone(selected.phone)}</span>
                {selected.contact && <Button asChild variant="outline" size="sm"><Link href={`/app/${slug}/contacts/${selected.contact.id}`}>Open contact</Link></Button>}
              </div>
              <ol className="grid max-h-[60dvh] gap-3 overflow-y-auto px-4 py-4" aria-label="Messages">
                {messages.map((m) => {
                  const out = m.direction === "outbound";
                  const line = statusLine(m);
                  const who = out ? (m.sender?.full_name || m.sender?.email || KIND_LABEL[m.kind] || "Automatic") : null;
                  return (
                    <li key={m.id} className={cn("grid max-w-[85%] gap-1", out ? "justify-self-end text-right" : "justify-self-start")}>
                      <p
                        className={cn(
                          "whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-left text-body",
                          out ? "bg-primary text-primary-foreground" : "bg-muted",
                          out && (m.status === "blocked" || m.status === "failed" || m.status === "undelivered") && "bg-muted text-muted-foreground line-through decoration-1",
                        )}
                      >
                        {m.body}
                      </p>
                      <p className="text-caption text-muted-foreground">
                        {formatDateTime(m.created_at, tz, now)}
                        {who && ` · ${who}`}
                        {line && ` · ${line}`}
                      </p>
                    </li>
                  );
                })}
              </ol>
              {canSend && selected.phone !== account?.owner_alert_phone && (
                <div className="border-t p-4"><ReplyForm slug={slug} conversationId={selected.id} aiDraft={aiDraft} /></div>
              )}
            </Card>
            </div>
          ) : (
            <Card className="hidden place-items-center p-10 text-label text-muted-foreground lg:grid">Pick a conversation.</Card>
          )}
        </div>
      )}
    </PageContainer>
  );
}
