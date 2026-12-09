import {
  BarChart3,
  Building2,
  CalendarDays,
  CreditCard,
  Globe,
  LayoutDashboard,
  Megaphone,
  MessagesSquare,
  Presentation,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Target,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

/** Icon registry for navigation. Add keys here for new sections (admin included). */
export const navIcons = {
  overview: LayoutDashboard,
  contacts: Users,
  leads: Target,
  appointments: CalendarDays,
  conversations: MessagesSquare,
  websites: Globe,
  seo: Search,
  marketing: Megaphone,
  automations: Workflow,
  analytics: BarChart3,
  settings: Settings,
  ai: Sparkles,
  businesses: Building2,
  billing: CreditCard,
  audit: ScrollText,
  demo: Presentation,
} satisfies Record<string, LucideIcon>;

export type NavIconName = keyof typeof navIcons;

export function NavIcon({ name, ...props }: { name: NavIconName } & React.ComponentProps<LucideIcon>) {
  const Icon = navIcons[name];
  return <Icon {...props} />;
}
