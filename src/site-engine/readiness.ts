import type { SiteSettings } from "./settings";
import type { SiteTheme } from "./theme";

/**
 * "Get your site ready": the few things that make a small-business website work, checked
 * against the saved draft. Each item says where to fix it. Pure, so it is easy to test.
 */
export type ReadinessItem = {
  key: string;
  label: string;
  hint: string;
  done: boolean;
  /** Where to fix it: a page id (or null for the home page) and an editor tab. */
  pageId: string | null;
  tab: "sections" | "design" | "page" | null;
};

type PageLike = { id: string; path: string; sections: unknown; seo: unknown };
type Section = { type?: string; hidden?: boolean; data?: Record<string, unknown> };

/** Starter text from templates and new sections that owners should replace before going live. */
export const STARTER_TEXT = [
  "Tell your story",
  "Tell customers",
  "Write your answer here",
  "Write your text here",
  "What's included and who it's for.",
  "Say what you do and where",
  "One or two sentences on why customers choose you.",
  "First service",
  "Second service",
  "Third service",
];

const sectionsOf = (p: PageLike): Section[] => (Array.isArray(p.sections) ? (p.sections as Section[]) : []).filter((s) => s && !s.hidden);
const items = (s: Section) => (Array.isArray(s.data?.items) ? (s.data!.items as Record<string, unknown>[]) : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function hasPhoto(s: Section) {
  const d = s.data ?? {};
  if (str(d.image)) return true;
  return items(s).some((i) => str(i.image) || str(i.src));
}

function containsStarterText(value: unknown): boolean {
  if (typeof value === "string") return STARTER_TEXT.some((t) => value.includes(t));
  if (Array.isArray(value)) return value.some(containsStarterText);
  if (value && typeof value === "object") return Object.values(value).some(containsStarterText);
  return false;
}

export function siteReadiness(site: { status: string; theme: SiteTheme; settings: SiteSettings }, pages: PageLike[]): ReadinessItem[] {
  const home = pages.find((p) => p.path === "") ?? pages[0];
  const find = (pred: (s: Section) => boolean) => pages.find((p) => sectionsOf(p).some(pred)) ?? null;
  const all = pages.flatMap((p) => sectionsOf(p).map((s) => ({ page: p, s })));

  const servicesPage = find((s) => s.type === "services");
  const starter = pages.find((p) => sectionsOf(p).some((s) => containsStarterText(s.data)));
  const photoPage = find(hasPhoto);
  const reviewsPage = find((s) => s.type === "testimonials");
  const homeSeo = (home?.seo ?? {}) as { description?: unknown };

  return [
    {
      key: "logo", label: "Add your logo", hint: "It appears at the top of every page.",
      done: Boolean(site.theme.logoUrl), pageId: home?.id ?? null, tab: "design",
    },
    {
      key: "services", label: "List your services", hint: "Name what you do so customers and Google know.",
      done: all.some(({ s }) => s.type === "services" && items(s).some((i) => str(i.name))), pageId: servicesPage?.id ?? home?.id ?? null, tab: "sections",
    },
    {
      key: "starter", label: "Replace the starter text", hint: "Swap the sample wording for your own.",
      done: !starter, pageId: starter?.id ?? home?.id ?? null, tab: "sections",
    },
    {
      key: "photos", label: "Add photos of your work", hint: "Real photos build trust faster than anything else.",
      done: Boolean(photoPage), pageId: home?.id ?? null, tab: "sections",
    },
    {
      key: "reviews", label: "Add customer reviews", hint: "Paste a few real reviews, with permission.",
      done: all.some(({ s }) => s.type === "testimonials" && items(s).some((i) => str(i.quote))), pageId: reviewsPage?.id ?? home?.id ?? null, tab: "sections",
    },
    {
      key: "google", label: "Write your Google description", hint: "The short text under your name in search results.",
      done: Boolean(str(homeSeo.description) || str(site.settings.seo.description)), pageId: home?.id ?? null, tab: "page",
    },
    {
      key: "publish", label: "Publish your website", hint: "Make it live for customers.",
      done: site.status === "live", pageId: null, tab: null,
    },
  ];
}
