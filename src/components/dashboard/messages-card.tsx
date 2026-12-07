import Link from "next/link";
import { cn } from "@/lib/utils";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { MessagePreview } from "./types";

export function MessagesCard({ messages, href }: { messages: MessagePreview[]; href: string }) {
  const unread = messages.filter((m) => m.unread).length;
  return (
    <Card className="gap-0">
      <CardHeader>
        <CardTitle>Recent messages</CardTitle>
        <CardDescription>{unread ? `${unread} unread conversations` : "You're all caught up"}</CardDescription>
        <CardAction>
          <Button asChild variant="ghost" size="sm" className="-mr-2">
            <Link href={href}>Open inbox</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-2 pb-2 pt-3">
        <ul className="flex flex-col">
          {messages.map((m) => (
            <li key={m.id} className="flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/60">
              <Avatar className="size-8">
                <AvatarFallback>{m.initials}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className={cn("truncate text-label", m.unread ? "font-semibold" : "font-medium")}>{m.customer}</p>
                  <Badge variant="muted" className="px-1 py-0 text-[0.625rem] uppercase tracking-wide">
                    {m.channel}
                  </Badge>
                  <time className="ml-auto shrink-0 text-caption text-muted-foreground">{m.time}</time>
                </div>
                <p className={cn("mt-0.5 truncate text-label", m.unread ? "text-foreground" : "text-muted-foreground")}>
                  {m.preview}
                </p>
              </div>
              {m.unread && <span className="mt-2 size-2 shrink-0 rounded-full bg-highlight" aria-label="Unread" />}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
