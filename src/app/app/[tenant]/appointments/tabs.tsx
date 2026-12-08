import Link from "next/link";
import type { StatusTone } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";

export const STATUS_TONE: Record<string, StatusTone> = { scheduled: "info", completed: "success", cancelled: "neutral", no_show: "warning" };

/** Sub-navigation for the Appointments area. Admins also see the setup pages. */
export function AppointmentsTabs({ slug, current, isAdmin }: { slug: string; current: "calendar" | "services" | "availability"; isAdmin: boolean }) {
  const base = `/app/${slug}/appointments`;
  const tabs = [
    { key: "calendar", label: "Calendar", href: base },
    { key: "services", label: "Services", href: `${base}/services` },
    ...(isAdmin ? [{ key: "availability", label: "Hours & rules", href: `${base}/availability` }] : []),
  ] as const;
  return (
    <nav aria-label="Appointments" className="mb-6 flex gap-1 overflow-x-auto border-b">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === current ? "page" : undefined}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-label font-medium text-muted-foreground transition-colors hover:text-foreground",
            t.key === current && "border-highlight text-foreground",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
