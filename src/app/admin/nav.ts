import type { NavGroup, NavItem } from "@/components/shell/nav-config";

export const adminNav: NavGroup[] = [
  { items: [{ segment: "", label: "Overview", icon: "overview", description: "Platform health at a glance." }] },
  {
    label: "Platform",
    items: [
      { segment: "tenants", label: "Businesses", icon: "businesses", description: "Create, edit, suspend and support business accounts." },
      { segment: "demo", label: "Demo data", icon: "demo", description: "Load, reset or remove the sample business used for demos." },
      { segment: "ai", label: "AI economics", icon: "ai", description: "AI cost, credits used and margin across every business." },
      { segment: "audit", label: "Audit log", icon: "audit", description: "Every sensitive action, who did it and when." },
    ],
  },
];
export const adminFooterNav: NavItem[] = [];
export const adminMobileTabs: NavItem[] = adminNav.flatMap((g) => g.items);
