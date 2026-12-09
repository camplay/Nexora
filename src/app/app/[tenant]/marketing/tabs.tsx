"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { MARKETING_TABS } from "./tab-list";

/** Section tabs for the Marketing pages. */
export function MarketingTabs() {
  const { tenant } = useParams<{ tenant: string }>();
  const pathname = usePathname();
  const base = `/app/${tenant}/marketing`;
  return (
    <nav aria-label="Marketing sections" className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b px-1">
      {MARKETING_TABS.map((t) => {
        const href = t.segment ? `${base}/${t.segment}` : base;
        const active = t.segment ? pathname.startsWith(href) : pathname === href;
        return (
          <Link
            key={t.segment}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-label font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/40",
              active ? "border-highlight text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
