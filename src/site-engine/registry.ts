import { z } from "zod";
import { image, link, text, type FieldDef } from "./fields";

/**
 * The section library. Each entry describes one kind of block a page can contain: its
 * editor fields, its validation schema and its layout variants. Rendering lives in
 * ./sections.tsx so this file stays safe to import in the browser (the editor uses it).
 *
 * Adding a section: add an entry here and a component in sections.tsx. A section built
 * for one client only goes in here too, with `custom: true`, so other sites never see it.
 */

const variant = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values).default(values[0]);

const linkFields = (name: string, label: string): FieldDef => ({ kind: "link", name, label });

const imageItem = z.object({ src: image(), alt: text(200) });

export const SECTIONS = {
  hero: {
    label: "Top banner",
    description: "The big opening banner with your headline and main buttons.",
    variants: { centered: "Centered", split: "Text and photo side by side", photo: "Full-width photo behind text" },
    schema: z.object({
      variant: variant(["centered", "split", "photo"]),
      eyebrow: text(80),
      heading: text(120),
      subheading: text(400),
      primary: link(),
      secondary: link(),
      image: image(),
      imageAlt: text(200),
    }),
    fields: [
      { kind: "text", name: "eyebrow", label: "Small line above the headline", max: 80, placeholder: "Locally owned in Boise" },
      { kind: "text", name: "heading", label: "Headline", max: 120 },
      { kind: "textarea", name: "subheading", label: "Supporting text", max: 400, rows: 3 },
      linkFields("primary", "Main button"),
      linkFields("secondary", "Second button"),
      { kind: "image", name: "image", label: "Photo" },
      { kind: "text", name: "imageAlt", label: "Photo description (for screen readers and Google)", max: 200 },
    ],
  },
  services: {
    label: "Services",
    description: "A grid of the services you offer. Also tells Google what you do.",
    variants: { cards: "Cards", list: "Simple list" },
    schema: z.object({
      variant: variant(["cards", "list"]),
      heading: text(120),
      intro: text(400),
      items: z
        .array(z.object({ name: text(80), description: text(300), price: text(40), link: link(), image: image() }))
        .max(24)
        .default([]),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      { kind: "textarea", name: "intro", label: "Intro", max: 400, rows: 2 },
      {
        kind: "list", name: "items", label: "Services", itemLabel: "Service", max: 24,
        fields: [
          { kind: "text", name: "name", label: "Name", max: 80 },
          { kind: "textarea", name: "description", label: "Description", max: 300, rows: 2 },
          { kind: "text", name: "price", label: "Price note", max: 40, placeholder: "From $49" },
          linkFields("link", "Link"),
          { kind: "image", name: "image", label: "Photo" },
        ],
      },
    ],
  },
  about: {
    label: "About",
    description: "Your story, with an optional photo.",
    variants: { imageRight: "Photo on the right", imageLeft: "Photo on the left", textOnly: "Text only" },
    schema: z.object({
      variant: variant(["imageRight", "imageLeft", "textOnly"]),
      heading: text(120),
      body: text(3000),
      image: image(),
      imageAlt: text(200),
      cta: link(),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      { kind: "textarea", name: "body", label: "Text", max: 3000, rows: 6, help: "Leave a blank line between paragraphs." },
      { kind: "image", name: "image", label: "Photo" },
      { kind: "text", name: "imageAlt", label: "Photo description", max: 200 },
      linkFields("cta", "Button"),
    ],
  },
  features: {
    label: "Why choose us",
    description: "Short reasons customers pick you.",
    variants: { grid: "Grid", checklist: "Checklist" },
    schema: z.object({
      variant: variant(["grid", "checklist"]),
      heading: text(120),
      intro: text(400),
      items: z.array(z.object({ title: text(80), body: text(300) })).max(12).default([]),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      { kind: "textarea", name: "intro", label: "Intro", max: 400, rows: 2 },
      {
        kind: "list", name: "items", label: "Reasons", itemLabel: "Reason", max: 12,
        fields: [
          { kind: "text", name: "title", label: "Title", max: 80 },
          { kind: "textarea", name: "body", label: "Detail", max: 300, rows: 2 },
        ],
      },
    ],
  },
  stats: {
    label: "Numbers",
    description: "A row of facts, like years in business or jobs completed. Use real figures only.",
    variants: { band: "Colored band", plain: "Plain" },
    schema: z.object({
      variant: variant(["band", "plain"]),
      heading: text(120),
      items: z.array(z.object({ value: text(20), label: text(60) })).max(6).default([]),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading (optional)", max: 120 },
      {
        kind: "list", name: "items", label: "Numbers", itemLabel: "Number", max: 6,
        fields: [
          { kind: "text", name: "value", label: "Value", max: 20, placeholder: "12+" },
          { kind: "text", name: "label", label: "Label", max: 60, placeholder: "Years serving the Treasure Valley" },
        ],
      },
    ],
  },
  process: {
    label: "How it works",
    description: "Numbered steps from first contact to finished job.",
    variants: { steps: "Steps" },
    schema: z.object({
      variant: variant(["steps"]),
      heading: text(120),
      intro: text(400),
      items: z.array(z.object({ title: text(80), body: text(300) })).max(8).default([]),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      { kind: "textarea", name: "intro", label: "Intro", max: 400, rows: 2 },
      {
        kind: "list", name: "items", label: "Steps", itemLabel: "Step", max: 8,
        fields: [
          { kind: "text", name: "title", label: "Title", max: 80 },
          { kind: "textarea", name: "body", label: "Detail", max: 300, rows: 2 },
        ],
      },
    ],
  },
  testimonials: {
    label: "Reviews",
    description: "Real quotes from real customers, with their permission.",
    variants: { cards: "Cards", single: "Large quotes, one per row" },
    schema: z.object({
      variant: variant(["cards", "single"]),
      heading: text(120),
      items: z
        .array(z.object({ quote: text(800), name: text(80), detail: text(80), rating: z.enum(["", "5", "4", "3"]).default("") }))
        .max(12)
        .default([]),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      {
        kind: "list", name: "items", label: "Reviews", itemLabel: "Review", max: 12,
        help: "Only add reviews customers actually gave you.",
        fields: [
          { kind: "textarea", name: "quote", label: "Quote", max: 800, rows: 3 },
          { kind: "text", name: "name", label: "Customer name", max: 80, placeholder: "Sarah M." },
          { kind: "text", name: "detail", label: "Detail", max: 80, placeholder: "Meridian · Google review" },
          { kind: "select", name: "rating", label: "Stars", options: [
            { value: "", label: "Don't show" }, { value: "5", label: "5" }, { value: "4", label: "4" }, { value: "3", label: "3" },
          ] },
        ],
      },
    ],
  },
  gallery: {
    label: "Photo gallery",
    description: "A grid of photos of your work.",
    variants: { grid: "Grid", masonry: "Mixed sizes" },
    schema: z.object({
      variant: variant(["grid", "masonry"]),
      heading: text(120),
      items: z.array(imageItem).max(24).default([]),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      {
        kind: "list", name: "items", label: "Photos", itemLabel: "Photo", max: 24,
        fields: [
          { kind: "image", name: "src", label: "Photo" },
          { kind: "text", name: "alt", label: "Description", max: 200 },
        ],
      },
    ],
  },
  faq: {
    label: "FAQ",
    description: "Common questions. Also added to Google's FAQ data for the page.",
    variants: { accordion: "Expandable", open: "All open" },
    schema: z.object({
      variant: variant(["accordion", "open"]),
      heading: text(120),
      items: z.array(z.object({ question: text(200), answer: text(1500) })).max(30).default([]),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      {
        kind: "list", name: "items", label: "Questions", itemLabel: "Question", max: 30,
        fields: [
          { kind: "text", name: "question", label: "Question", max: 200 },
          { kind: "textarea", name: "answer", label: "Answer", max: 1500, rows: 3 },
        ],
      },
    ],
  },
  serviceArea: {
    label: "Service area",
    description: "The towns you serve. Uses the list from your business settings unless you enter one here.",
    variants: { chips: "Town list" },
    schema: z.object({
      variant: variant(["chips"]),
      heading: text(120),
      intro: text(400),
      areas: z.array(z.object({ name: text(80) })).max(40).default([]),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      { kind: "textarea", name: "intro", label: "Intro", max: 400, rows: 2 },
      { kind: "list", name: "areas", label: "Towns", itemLabel: "Town", max: 40, fields: [{ kind: "text", name: "name", label: "Town", max: 80 }] },
    ],
  },
  cta: {
    label: "Call-to-action banner",
    description: "A bold band asking visitors to call, book or get a quote.",
    variants: { band: "Colored band", card: "Card" },
    schema: z.object({
      variant: variant(["band", "card"]),
      heading: text(120),
      body: text(400),
      primary: link(),
      secondary: link(),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      { kind: "textarea", name: "body", label: "Text", max: 400, rows: 2 },
      linkFields("primary", "Main button"),
      linkFields("secondary", "Second button"),
    ],
  },
  contact: {
    label: "Contact details",
    description: "Phone, email, address and hours from your business settings, with a contact form that sends messages straight to your Leads.",
    variants: { split: "Details and hours", compact: "Compact" },
    schema: z.object({
      variant: variant(["split", "compact"]),
      heading: text(120),
      intro: text(400),
      showHours: z.boolean().default(true),
      showAddress: z.boolean().default(true),
      showForm: z.boolean().default(true),
      formHeading: text(80),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      { kind: "textarea", name: "intro", label: "Intro", max: 400, rows: 2 },
      { kind: "toggle", name: "showHours", label: "Show opening hours" },
      { kind: "toggle", name: "showAddress", label: "Show street address", help: "Turn off if you work from home and only travel to customers." },
      { kind: "toggle", name: "showForm", label: "Show contact form", help: "Messages become contacts and leads in your CRM, and owners get an email." },
      { kind: "text", name: "formHeading", label: "Form heading", max: 80, placeholder: "Request a free quote" },
    ],
  },
  booking: {
    label: "Online booking",
    description: "Customers pick a service and an open time, then book. Uses the services and booking hours in Appointments.",
    variants: { card: "Card", plain: "Plain" },
    schema: z.object({
      variant: variant(["card", "plain"]),
      heading: text(120),
      intro: text(400),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120, placeholder: "Book online" },
      { kind: "textarea", name: "intro", label: "Intro", max: 400, rows: 2 },
    ],
  },
  richText: {
    label: "Text",
    description: "Plain paragraphs, for policies or longer explanations.",
    variants: { narrow: "Narrow column", wide: "Wide column" },
    schema: z.object({
      variant: variant(["narrow", "wide"]),
      heading: text(120),
      body: text(10000),
    }),
    fields: [
      { kind: "text", name: "heading", label: "Heading", max: 120 },
      { kind: "textarea", name: "body", label: "Text", max: 10000, rows: 10, help: "Blank line = new paragraph. Lines starting with \"## \" become subheadings, \"- \" become bullet points." },
    ],
  },
} satisfies Record<string, SectionDef>;

export type SectionDef = {
  label: string;
  description: string;
  variants: Record<string, string>;
  schema: z.ZodObject;
  fields: FieldDef[];
  custom?: boolean;
};

export type SectionType = keyof typeof SECTIONS;
export type SectionData<T extends SectionType> = z.output<(typeof SECTIONS)[T]["schema"]>;

export const SECTION_TYPES = Object.keys(SECTIONS) as SectionType[];

export const isSectionType = (t: unknown): t is SectionType => typeof t === "string" && t in SECTIONS;

/** One block on a page as stored in pages.sections. */
export const sectionSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{6,24}$/),
  type: z.string(),
  hidden: z.boolean().default(false),
  data: z.record(z.string(), z.unknown()).default({}),
});
export type StoredSection = z.output<typeof sectionSchema>;

export type ParsedSection = { [T in SectionType]: { id: string; type: T; hidden: boolean; data: SectionData<T> } }[SectionType];

/** Validates one stored section. Unknown types and invalid data return an error message. */
export function parseSection(raw: unknown): { ok: true; section: ParsedSection } | { ok: false; error: string } {
  const base = sectionSchema.safeParse(raw);
  if (!base.success) return { ok: false, error: "This section is damaged." };
  const { id, type, hidden, data } = base.data;
  if (!isSectionType(type)) return { ok: false, error: `Unknown section type "${type}".` };
  const parsed = SECTIONS[type].schema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${SECTIONS[type].label}: ${issue?.path.join(".") || "content"}: ${issue?.message}` };
  }
  return { ok: true, section: { id, type, hidden, data: parsed.data } as ParsedSection };
}

/** Validates a whole page's sections; returns the cleaned list or the first problem. */
export function parseSections(raw: unknown): { ok: true; sections: ParsedSection[] } | { ok: false; error: string; index: number } {
  if (!Array.isArray(raw)) return { ok: false, error: "Page content must be a list of sections.", index: -1 };
  if (raw.length > 40) return { ok: false, error: "A page can have at most 40 sections.", index: -1 };
  const out: ParsedSection[] = [];
  const ids = new Set<string>();
  for (const [i, item] of raw.entries()) {
    const r = parseSection(item);
    if (!r.ok) return { ok: false, error: r.error, index: i };
    if (ids.has(r.section.id)) return { ok: false, error: "Two sections share an id.", index: i };
    ids.add(r.section.id);
    out.push(r.section);
  }
  return { ok: true, sections: out };
}

/** A new, empty block of the given type with all defaults filled in. */
export function newSection(type: SectionType, data: Record<string, unknown> = {}): StoredSection {
  return { id: newSectionId(), type, hidden: false, data: SECTIONS[type].schema.parse(data) as Record<string, unknown> };
}

export function newSectionId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}
