import { z } from "zod";

/**
 * A site's look, stored as JSON on sites.theme. Colors are validated hex values and fonts
 * come from a fixed list, so nothing a user types can inject CSS.
 */
export const FONT_CHOICES = {
  inter: "Inter",
  manrope: "Manrope",
  poppins: "Poppins",
  montserrat: "Montserrat",
  oswald: "Oswald",
  playfair: "Playfair Display",
  merriweather: "Merriweather",
  lora: "Lora",
} as const;
export type FontKey = keyof typeof FONT_CHOICES;
const fontKeys = Object.keys(FONT_CHOICES) as [FontKey, ...FontKey[]];

const hex = (fallback: string) =>
  z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit color like #0B1220.")
    .transform((v) => v.toLowerCase())
    .default(fallback);

export const themeSchema = z.object({
  colors: z
    .object({
      primary: hex("#1f6f50"),
      accent: hex("#f2a93b"),
      background: hex("#ffffff"),
      surface: hex("#f5f7f6"),
      text: hex("#13201b"),
      dark: hex("#10231b"),
    })
    .default({ primary: "#1f6f50", accent: "#f2a93b", background: "#ffffff", surface: "#f5f7f6", text: "#13201b", dark: "#10231b" }),
  fonts: z
    .object({ heading: z.enum(fontKeys).default("manrope"), body: z.enum(fontKeys).default("inter") })
    .default({ heading: "manrope", body: "inter" }),
  radius: z.enum(["none", "small", "medium", "large"]).default("medium"),
  buttonStyle: z.enum(["solid", "pill", "outline"]).default("solid"),
  logoUrl: z
    .string()
    .trim()
    .max(1000)
    .refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "Use a full https:// image link.")
    .default(""),
});
export type SiteTheme = z.output<typeof themeSchema>;

export function parseTheme(raw: unknown): SiteTheme {
  const r = themeSchema.safeParse(raw ?? {});
  return r.success ? r.data : themeSchema.parse({});
}

/** Starter palettes for home-service trades. Owners can change every color afterwards. */
export const PALETTES: { key: string; label: string; colors: SiteTheme["colors"] }[] = [
  { key: "evergreen", label: "Evergreen (lawn, landscaping)", colors: { primary: "#1f6f50", accent: "#f2a93b", background: "#ffffff", surface: "#f5f7f6", text: "#13201b", dark: "#10231b" } },
  { key: "harbor", label: "Harbor (cleaning, pools, plumbing)", colors: { primary: "#1d5fa8", accent: "#14b8a6", background: "#ffffff", surface: "#f3f6fa", text: "#0f1a2a", dark: "#0b1730" } },
  { key: "ember", label: "Ember (roofing, HVAC, electrical)", colors: { primary: "#c2410c", accent: "#1e293b", background: "#ffffff", surface: "#faf6f3", text: "#1c1410", dark: "#1c1917" } },
  { key: "slate", label: "Slate (detailing, contractors)", colors: { primary: "#111827", accent: "#00d4b4", background: "#ffffff", surface: "#f4f5f7", text: "#111827", dark: "#0b1220" } },
];

/** Readable text color (black or white) for a given background hex. */
export function contrastText(bg: string) {
  const n = parseInt(bg.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.4 ? "#0b0f14" : "#ffffff";
}

const RADIUS = { none: "0px", small: "6px", medium: "12px", large: "20px" } as const;

/** CSS custom properties applied on the site root. All values come from validated data. */
export function themeVars(theme: SiteTheme): Record<string, string> {
  const c = theme.colors;
  return {
    "--site-primary": c.primary,
    "--site-on-primary": contrastText(c.primary),
    "--site-accent": c.accent,
    "--site-on-accent": contrastText(c.accent),
    "--site-bg": c.background,
    "--site-surface": c.surface,
    "--site-text": c.text,
    "--site-dark": c.dark,
    "--site-on-dark": contrastText(c.dark),
    "--site-radius": RADIUS[theme.radius],
    "--site-button-radius": theme.buttonStyle === "pill" ? "999px" : RADIUS[theme.radius],
  };
}
