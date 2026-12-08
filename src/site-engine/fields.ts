import { z } from "zod";

/**
 * Field descriptors drive the section editor form. Each section declares its fields once;
 * the editor renders them and the Zod schema validates what is saved.
 */
export type FieldDef =
  | { kind: "text"; name: string; label: string; max?: number; help?: string; placeholder?: string }
  | { kind: "textarea"; name: string; label: string; max?: number; help?: string; rows?: number }
  | { kind: "link"; name: string; label: string; help?: string }
  | { kind: "image"; name: string; label: string; help?: string }
  | { kind: "select"; name: string; label: string; options: { value: string; label: string }[]; help?: string }
  | { kind: "toggle"; name: string; label: string; help?: string }
  | { kind: "list"; name: string; label: string; itemLabel: string; max: number; fields: FieldDef[]; help?: string };

const HREF = /^(\/[^\s]*|#[\w-]*|https:\/\/[^\s]+|tel:[+\d\s().-]+|mailto:[^\s@]+@[^\s@]+)$/;

export const text = (max = 200) => z.string().trim().max(max, `Keep this under ${max} characters.`).default("");
export const href = () =>
  z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || HREF.test(v), "Use a page path like /contact, a full https:// link, tel: or mailto:.")
    .default("");
export const image = () =>
  z
    .string()
    .trim()
    .max(1000)
    .refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "Use a full https:// image link.")
    .default("");
export const link = () => z.object({ label: text(60), href: href() }).default({ label: "", href: "" });

/** True when a link has both a label and a destination, so it is worth rendering. */
export const hasLink = (l?: { label?: string; href?: string }) => Boolean(l?.label && l?.href);
