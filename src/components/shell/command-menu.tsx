"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { CalendarPlus, Loader2, Moon, Sparkles, Sun, User, UserPlus } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useAskNexora } from "./ask-nexora";
import { commandSearchAction, type CommandResult } from "./command-search-action";
import type { NavItem } from "./nav-config";
import { NavIcon } from "./nav-icons";
import { hrefFor } from "./nav-link";
import { useShell } from "./shell-context";

/**
 * ⌘K menu: go to a section, find a customer, or start something new. Customer search only
 * runs in a real business workspace (`searchSlug`), after a short pause in typing.
 */
export function CommandMenu({ items, basePath, searchSlug }: { items: NavItem[]; basePath: string; searchSlug?: string }) {
  const { commandOpen, setCommandOpen } = useShell();
  const router = useRouter();
  const { setTheme } = useTheme();
  const askNexora = useAskNexora();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CommandResult[]>([]);
  const [searching, setSearching] = useState(false);
  const latest = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (!searchSlug || q.length < 2) return;
    const id = ++latest.current;
    const timer = setTimeout(() => {
      setSearching(true);
      commandSearchAction(searchSlug, q)
        .then((r) => { if (id === latest.current) setResults(r); })
        .catch(() => { if (id === latest.current) setResults([]); })
        .finally(() => { if (id === latest.current) setSearching(false); });
    }, 200);
    return () => clearTimeout(timer);
  }, [query, searchSlug]);

  const onOpenChange = (open: boolean) => {
    setCommandOpen(open);
    if (!open) {
      setQuery("");
      setResults([]);
    }
  };
  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };
  const shown = query.trim().length >= 2 ? results : [];

  return (
    <CommandDialog
      open={commandOpen}
      onOpenChange={onOpenChange}
      title="Search"
      description={searchSlug ? "Find a customer, jump to a section or start something new" : "Jump to a section"}
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder={searchSlug ? "Search customers, sections and actions…" : "Go to a section…"}
      />
      <CommandList>
        <CommandEmpty>{searching ? "Searching…" : "Nothing found."}</CommandEmpty>
        {searchSlug && (shown.length > 0 || searching) && (
          <CommandGroup heading="Customers">
            {shown.map((r) => (
              // The query is part of the value so cmdk's own filter never hides a server match.
              <CommandItem key={r.id} value={`customer ${r.id} ${r.label} ${r.detail} ${query}`} onSelect={() => run(() => router.push(r.href))}>
                <User />
                <span className="truncate">{r.label}</span>
                {r.detail && <span className="ml-auto hidden truncate text-caption text-muted-foreground sm:block">{r.detail}</span>}
              </CommandItem>
            ))}
            {searching && shown.length === 0 && (
              <CommandItem disabled value={`searching ${query}`}>
                <Loader2 className="animate-spin" /> Searching…
              </CommandItem>
            )}
          </CommandGroup>
        )}
        {askNexora && (
          <CommandGroup heading="Ask Nexora">
            {/* The query is part of the value so cmdk's filter always keeps this item. */}
            <CommandItem value={`ask nexora ai question ${query}`} onSelect={() => run(() => askNexora.open(query.trim().length >= 3 ? query : undefined))}>
              <Sparkles className="text-highlight" />
              <span className="truncate">{query.trim().length >= 3 ? <>Ask Nexora: “{query.trim()}”</> : "Ask Nexora a question"}</span>
            </CommandItem>
          </CommandGroup>
        )}
        {searchSlug && (
          <CommandGroup heading="Create">
            <CommandItem value="new contact customer add" onSelect={() => run(() => router.push(`${basePath}/contacts/new`))}>
              <UserPlus /> New contact
            </CommandItem>
            <CommandItem value="book appointment new schedule" onSelect={() => run(() => router.push(`${basePath}/appointments/new`))}>
              <CalendarPlus /> Book an appointment
            </CommandItem>
          </CommandGroup>
        )}
        <CommandGroup heading="Go to">
          {items.map((item) => (
            <CommandItem
              key={item.segment}
              value={`${item.label} ${item.description}`}
              onSelect={() => run(() => router.push(hrefFor(basePath, item.segment)))}
            >
              <NavIcon name={item.icon} />
              <span>{item.label}</span>
              <span className="ml-auto hidden truncate text-caption text-muted-foreground sm:block">{item.description}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Appearance">
          <CommandItem value="light mode theme" onSelect={() => run(() => setTheme("light"))}>
            <Sun /> Light mode
          </CommandItem>
          <CommandItem value="dark mode theme" onSelect={() => run(() => setTheme("dark"))}>
            <Moon /> Dark mode
          </CommandItem>
          <CommandItem value="system theme automatic device" onSelect={() => run(() => setTheme("system"))}>
            <Sun /> Match my device
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
