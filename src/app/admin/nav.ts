import type { NavGroup, NavItem } from "@/components/shell/nav-config";

export const adminNav: NavGroup[] = [
  { items: [{ segment: "", label: "Overview", icon: "overview", description: "Platform health at a glance." }] },
  {
    label: "Platform",
    items: [
      { segment: "tenants", label: "Businesses", icon: "businesses", description: "Create, edit, suspend and support business accounts." },
      { segment: "audit", label: "Audit log", icon: "audit", description: "Every sensitive action, who did it and when." },
    ],
  },
];
export const adminFooterNav: NavItem[] = [];
export const adminMobileTabs: NavItem[] = adminNav.flatMap((g) => g.items);
