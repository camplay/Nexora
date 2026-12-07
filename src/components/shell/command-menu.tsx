"use client";

import { NavIcon } from "./nav-icons";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { NavItem } from "./nav-config";
import { hrefFor } from "./nav-link";
import { useShell } from "./shell-context";

/** ⌘K menu. Navigation only for now; record search plugs in here once data is live. */
export function CommandMenu({ items, basePath }: { items: NavItem[]; basePath: string }) {
  const { commandOpen, setCommandOpen } = useShell();
  const router = useRouter();
  const { setTheme } = useTheme();

  const run = (fn: () => void) => {
    setCommandOpen(false);
    fn();
  };

  return (
    <CommandDialog open={commandOpen} onOpenChange={setCommandOpen} title="Go to" description="Jump to a section">
      <CommandInput placeholder="Go to a section…" />
      <CommandList>
        <CommandEmpty>No matching section.</CommandEmpty>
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
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
