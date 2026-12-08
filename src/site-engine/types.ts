import type { ParsedSection } from "./registry";
import type { PageSeo, SiteSettings } from "./settings";
import type { SiteTheme } from "./theme";

export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export const DAYS: { key: DayKey; label: string; schema: string }[] = [
  { key: "mon", label: "Monday", schema: "Monday" },
  { key: "tue", label: "Tuesday", schema: "Tuesday" },
  { key: "wed", label: "Wednesday", schema: "Wednesday" },
  { key: "thu", label: "Thursday", schema: "Thursday" },
  { key: "fri", label: "Friday", schema: "Friday" },
  { key: "sat", label: "Saturday", schema: "Saturday" },
  { key: "sun", label: "Sunday", schema: "Sunday" },
];
/** business_profiles.hours: a day maps to opening times, or is missing when closed. */
export type Hours = Partial<Record<DayKey, { open: string; close: string }>>;

export type Business = {
  name: string;
  industry: string | null;
  timezone: string;
  legal_name: string | null;
  phone: string | null;
  email: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  country: string | null;
  service_area: string[] | null;
  hours: Hours | null;
  social: Record<string, string> | null;
};

export type NavPage = { path: string; title: string; show_in_nav: boolean; noindex: boolean; updated_at: string };

/** Everything the renderer needs about a site, whether live or a dashboard preview. */
export type RenderSite = {
  id: string;
  slug: string;
  name: string;
  theme: SiteTheme;
  settings: SiteSettings;
  business: Business;
  pages: NavPage[];
  primaryDomain: string | null;
  /** Prefix for internal links: "" on a custom domain, "/sites/slug" on the platform host. */
  basePath: string;
  /** Absolute origin used for canonical URLs, sitemaps and structured data. */
  origin: string;
  preview: boolean;
  /** Year of the last publish, for the footer (avoids reading the clock while rendering). */
  copyrightYear: number | null;
};

export type RenderPage = {
  path: string;
  title: string;
  seo: PageSeo;
  noindex: boolean;
  sections: ParsedSection[];
};
