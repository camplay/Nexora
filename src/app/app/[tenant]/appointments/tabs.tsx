import { SectionTabs } from "@/components/shell/link-tabs";
import { STATUS_TONES } from "@/lib/booking";

export const STATUS_TONE: Record<string, (typeof STATUS_TONES)[keyof typeof STATUS_TONES]> = STATUS_TONES;

/** Sub-navigation for the Appointments area. Admins also see the setup pages. */
export function AppointmentsTabs({ slug, current, isAdmin }: { slug: string; current: "calendar" | "services" | "availability"; isAdmin: boolean }) {
  const base = `/app/${slug}/appointments`;
  const tabs = [
    { key: "calendar", label: "Calendar", href: base },
    { key: "services", label: "Services", href: `${base}/services` },
    ...(isAdmin ? [{ key: "availability", label: "Hours & rules", href: `${base}/availability` }] : []),
  ] as const;
  return <SectionTabs label="Appointments" current={current} items={tabs.map((t) => ({ ...t }))} />;
}
