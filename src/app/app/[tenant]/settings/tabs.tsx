import { SectionTabs } from "@/components/shell/link-tabs";

/** Sub-navigation for Settings. */
export function SettingsTabs({ slug, current }: { slug: string; current: "general" | "customize" }) {
  const base = `/app/${slug}/settings`;
  return (
    <SectionTabs label="Settings" current={current} items={[
      { key: "general", label: "General", href: base },
      { key: "customize", label: "Customize", href: `${base}/customize` },
    ]} />
  );
}
