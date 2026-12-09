import type { NavIconName } from "./nav-icons";

export interface NavItem {
  /** Path segment under the workspace root; "" is the overview. */
  segment: string;
  label: string;
  /** Icon key (see nav-icons.tsx). A string so configs can cross the server/client boundary. */
  icon: NavIconName;
  description: string;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

/**
 * Business dashboard navigation. The shell renders any NavGroup[], so the
 * platform admin area can pass its own config to the same components.
 */
export const workspaceNav: NavGroup[] = [
  {
    items: [{ segment: "", label: "Overview", icon: "overview", description: "Your business at a glance." }],
  },
  {
    label: "Customers",
    items: [
      { segment: "contacts", label: "Contacts", icon: "contacts", description: "Every customer, their history, notes and tags." },
      { segment: "leads", label: "Leads", icon: "leads", description: "Your pipeline from first inquiry to booked job." },
      { segment: "appointments", label: "Appointments", icon: "appointments", description: "Calendar, bookings and availability." },
      { segment: "conversations", label: "Conversations", icon: "conversations", description: "Two-way SMS and email with customers." },
    ],
  },
  {
    label: "Growth",
    items: [
      { segment: "websites", label: "Websites", icon: "websites", description: "Pages, content, images, domains and publishing." },
      { segment: "marketing", label: "Marketing", icon: "marketing", description: "Campaigns, where your customers come from, and what your marketing earns." },
      { segment: "seo", label: "SEO Manager", icon: "seo", description: "Titles, descriptions, schema and local search." },
      { segment: "automations", label: "Automations", icon: "automations", description: "Reminders, follow-ups and notifications." },
      { segment: "analytics", label: "Analytics", icon: "analytics", description: "Traffic, conversions and revenue trends." },
    ],
  },
  {
    label: "AI",
    items: [
      { segment: "ai", label: "AI", icon: "ai", description: "Suggestions, approvals, activity, credits and what AI may do." },
    ],
  },
];

export const workspaceFooterNav: NavItem[] = [
  { segment: "settings", label: "Settings", icon: "settings", description: "Business details, team, billing and integrations." },
];

export const allWorkspaceNavItems = [...workspaceNav.flatMap((g) => g.items), ...workspaceFooterNav];

export function findNavItem(segment: string) {
  return allWorkspaceNavItems.find((i) => i.segment === segment);
}
