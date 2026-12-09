import type { ParsedSection } from "./registry";

// A plain-English SEO checklist for one page, like the ones in popular SEO plugins.
// Pure function: the page editor runs it on the saved draft.

export type SeoCheck = { id: string; status: "good" | "warn" | "bad"; message: string };

export type SeoCheckInput = {
  /** The full title Google will show (page title plus site suffix). */
  title: string;
  /** The description Google will show (own or fallback). */
  description: string;
  /** Page address without the leading slash; '' is home. */
  path: string;
  noindex: boolean;
  sections: ParsedSection[];
  focusKeyword: string;
  hasShareImage: boolean;
};

const SKIP_KEYS = new Set(["variant", "href", "src", "image", "id"]);

/** All visible words on the page, in order. */
export function pageText(sections: ParsedSection[]) {
  const out: string[] = [];
  const walk = (v: unknown, key = "") => {
    if (typeof v === "string") {
      if (!SKIP_KEYS.has(key) && !/^(https?:|tel:|mailto:|\/|#)/.test(v)) out.push(v);
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  for (const s of sections) if (!s.hidden) walk(s.data);
  return out.join(" ").replace(/\s+/g, " ").trim();
}

/** Images on the page that have no description for screen readers and Google. */
export function imagesMissingAlt(sections: ParsedSection[]) {
  let missing = 0;
  for (const s of sections) {
    if (s.hidden) continue;
    const d = s.data as Record<string, unknown>;
    if (typeof d.image === "string" && d.image && "imageAlt" in d && !d.imageAlt) missing++;
    for (const v of Object.values(d)) {
      if (!Array.isArray(v)) continue;
      for (const item of v as Record<string, unknown>[]) {
        if (item && typeof item.src === "string" && item.src && "alt" in item && !item.alt) missing++;
      }
    }
  }
  return missing;
}

function mainHeading(sections: ParsedSection[]) {
  const first = sections.find((s) => !s.hidden);
  return first?.type === "hero" ? String(first.data.heading ?? "") : "";
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const contains = (hay: string, needle: string) => ` ${norm(hay)} `.includes(` ${norm(needle)} `);
const words = (s: string) => (s.match(/[\p{L}\p{N}']+/gu) ?? []).length;

export function seoChecks(input: SeoCheckInput): SeoCheck[] {
  const checks: SeoCheck[] = [];
  const add = (id: string, status: SeoCheck["status"], message: string) => checks.push({ id, status, message });

  if (input.noindex) add("indexing", "bad", "This page is hidden from Google. Turn off “Hide from Google” if you want it found.");

  const t = input.title.length;
  if (t === 0) add("title", "bad", "Add a title for Google.");
  else if (t < 30) add("title", "warn", `The Google title is short (${t} characters). 30 to 60 works best.`);
  else if (t > 60) add("title", "warn", `The Google title is ${t} characters, so Google may cut it off. Aim for 60 or fewer.`);
  else add("title", "good", `The Google title is a good length (${t} characters).`);

  const d = input.description.length;
  if (d === 0) add("description", "bad", "Add a description for Google. Without one, Google picks its own text.");
  else if (d < 70) add("description", "warn", `The description is short (${d} characters). 70 to 160 works best.`);
  else if (d > 160) add("description", "warn", `The description is ${d} characters, so Google may cut it off. Aim for 160 or fewer.`);
  else add("description", "good", `The description is a good length (${d} characters).`);

  const h1 = mainHeading(input.sections);
  if (h1) add("heading", "good", "The page starts with a main headline.");
  else add("heading", "warn", "Start the page with a Top banner section so it has a clear main headline.");

  const text = pageText(input.sections);
  const count = words(text);
  if (count < 150) add("length", "warn", `The page has about ${count} words. Pages with 300 or more usually rank better.`);
  else if (count < 300) add("length", "warn", `The page has about ${count} words. Adding more detail (300 or more) usually helps.`);
  else add("length", "good", `The page has about ${count} words.`);

  const missing = imagesMissingAlt(input.sections);
  if (missing > 0) add("alt", "warn", `${missing} ${missing === 1 ? "photo has" : "photos have"} no description. Describe each photo for Google and screen readers.`);

  if (!input.hasShareImage) add("share", "warn", "Add a sharing image so links to this page look good in texts and social media.");

  const kw = input.focusKeyword.trim();
  if (kw) {
    const inTitle = contains(input.title, kw);
    const inDesc = contains(input.description, kw);
    const inHeading = h1 ? contains(h1, kw) : false;
    const inUrl = input.path === "" || contains(input.path.replace(/[-/]/g, " "), kw);
    const occurrences = norm(text).split(norm(kw)).length - 1;
    add("kw-title", inTitle ? "good" : "warn", inTitle ? `The title uses “${kw}”.` : `Use “${kw}” in the Google title.`);
    add("kw-description", inDesc ? "good" : "warn", inDesc ? `The description uses “${kw}”.` : `Use “${kw}” in the description.`);
    if (h1) add("kw-heading", inHeading ? "good" : "warn", inHeading ? `The main headline uses “${kw}”.` : `Use “${kw}” in the main headline.`);
    if (input.path !== "") add("kw-url", inUrl ? "good" : "warn", inUrl ? `The page address matches “${kw}”.` : `Consider a page address with “${kw}” in it.`);
    add("kw-body", occurrences > 0 ? "good" : "warn", occurrences > 0 ? `“${kw}” appears ${occurrences} ${occurrences === 1 ? "time" : "times"} on the page.` : `“${kw}” doesn't appear on the page yet.`);
  }

  return checks;
}

/** 0 to 100, for a simple score badge. Good counts fully, warnings half. */
export function seoScore(checks: SeoCheck[]) {
  if (checks.length === 0) return 0;
  const points = checks.reduce((n, c) => n + (c.status === "good" ? 1 : c.status === "warn" ? 0.5 : 0), 0);
  return Math.round((points / checks.length) * 100);
}
