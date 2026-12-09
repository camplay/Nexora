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
  { key: "sunrise", label: "Sunrise (cleaning, home care)", colors: { primary: "#b45309", accent: "#0e7490", background: "#ffffff", surface: "#fffaf0", text: "#1f1a14", dark: "#292017" } },
  { key: "orchid", label: "Orchid (salons, wellness)", colors: { primary: "#7e3a8c", accent: "#d97706", background: "#ffffff", surface: "#faf5fb", text: "#1e1422", dark: "#241629" } },
  { key: "canyon", label: "Canyon (masonry, fencing, outdoor)", colors: { primary: "#9a3412", accent: "#4d7c0f", background: "#fffdf9", surface: "#f6efe6", text: "#231a12", dark: "#2b2118" } },
  { key: "glacier", label: "Glacier (pest control, windows, junk removal)", colors: { primary: "#0f766e", accent: "#2563eb", background: "#ffffff", surface: "#f0f7f7", text: "#0f1d1c", dark: "#0c1f1e" } },
];

/** Heading and body fonts that look good together. Owners can still mix their own. */
export const FONT_PAIRS: { key: string; label: string; heading: FontKey; body: FontKey }[] = [
  { key: "modern", label: "Modern", heading: "manrope", body: "inter" },
  { key: "friendly", label: "Friendly", heading: "poppins", body: "inter" },
  { key: "bold", label: "Bold", heading: "montserrat", body: "inter" },
  { key: "strong", label: "Strong", heading: "oswald", body: "inter" },
  { key: "classic", label: "Classic", heading: "playfair", body: "lora" },
  { key: "trusted", label: "Trusted", heading: "merriweather", body: "inter" },
  { key: "warm", label: "Warm", heading: "lora", body: "manrope" },
  { key: "simple", label: "Simple", heading: "inter", body: "inter" },
];

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colors (1 to 21). 4.5 or more is readable body text. */
export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Plain-English warnings for color pairs visitors would struggle to read. */
export function readabilityWarnings(colors: SiteTheme["colors"]): string[] {
  const valid = (v: string) => /^#[0-9a-f]{6}$/i.test(v);
  if (!Object.values(colors).every(valid)) return [];
  const out: string[] = [];
  if (contrastRatio(colors.text, colors.background) < 4.5) out.push("Text is hard to read on the page background. Make one darker or lighter.");
  if (contrastRatio(colors.text, colors.surface) < 4.5) out.push("Text is hard to read on the soft background sections.");
  if (contrastRatio(colors.primary, colors.background) < 3) out.push("The main color is too pale to see on the page background, so links and outline buttons will be hard to spot.");
  if (contrastRatio(colors.primary, contrastText(colors.primary)) < 4.5) out.push("Button text is hard to read on the main color.");
  return out;
}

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
