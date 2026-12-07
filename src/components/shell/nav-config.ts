import {
  BarChart3,
  CalendarDays,
  Globe,
  LayoutDashboard,
  MessagesSquare,
  Search,
  Settings,
  Target,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  /** Path segment under the workspace root; "" is the overview. */
  segment: string;
  label: string;
  icon: LucideIcon;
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
    items: [{ segment: "", label: "Overview", icon: LayoutDashboard, description: "Your business at a glance." }],
  },
  {
    label: "Customers",
    items: [
      { segment: "contacts", label: "Contacts", icon: Users, description: "Every customer, their history, notes and tags." },
      { segment: "leads", label: "Leads", icon: Target, description: "Your pipeline from first inquiry to booked job." },
      { segment: "appointments", label: "Appointments", icon: CalendarDays, description: "Calendar, bookings and availability." },
      { segment: "conversations", label: "Conversations", icon: MessagesSquare, description: "Two-way SMS and email with customers." },
    ],
  },
  {
    label: "Growth",
    items: [
      { segment: "websites", label: "Websites", icon: Globe, description: "Pages, content, images, domains and publishing." },
      { segment: "seo", label: "SEO Manager", icon: Search, description: "Titles, descriptions, schema and local search." },
      { segment: "automations", label: "Automations", icon: Workflow, description: "Reminders, follow-ups and notifications." },
      { segment: "analytics", label: "Analytics", icon: BarChart3, description: "Traffic, conversions and revenue trends." },
    ],
  },
];

export const workspaceFooterNav: NavItem[] = [
  { segment: "settings", label: "Settings", icon: Settings, description: "Business details, team, billing and integrations." },
];

export const allWorkspaceNavItems = [...workspaceNav.flatMap((g) => g.items), ...workspaceFooterNav];

export function findNavItem(segment: string) {
  return allWorkspaceNavItems.find((i) => i.segment === segment);
}
