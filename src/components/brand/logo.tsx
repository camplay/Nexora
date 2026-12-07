import { cn } from "@/lib/utils";

/**
 * NEXORA brand marks.
 *
 * The symbol is a solid geometric N: a vertical stem and a connecting diagonal
 * in navy, and a forward-leaning teal stroke that rises above the stem. It
 * reads as an N, as a path moving forward, and as growth. Geometry lives on a
 * 48-unit grid and matches the static files in /public/brand.
 */

const MARK_BASE = "M9 10h6.5L33 36.5V38h-6.5L15.5 21.3V38H9z";
const MARK_RISE = "M28.6 38h6.2L41.4 8h-6.2z";
/** Centers the mark (bbox 9–41.4 × 8–38) in a 48 box. */
const MARK_CENTER = "translate(24 24) translate(-25.2 -23)";
const WORDMARK = "M5.67 0L2.16 0L2.16-19.17L6.26-19.17L14.53-4.75L14.53-19.17L18.04-19.17L18.04 0L13.82 0L5.67-14.01L5.67 0ZM37.10 0L23.98 0L23.98-19.17L36.88-19.17L36.88-16.12L27.49-16.12L27.49-11.12L36.56-11.12L36.56-8.10L27.49-8.10L27.49-3.05L37.10-3.05L37.10 0ZM44.47 0L40.39 0L46.85-9.61L40.45-19.17L44.55-19.17L49.01-12.29L53.35-19.17L57.43-19.17L51.06-9.67L57.51 0L53.43 0L48.95-6.99L44.47 0ZM69.77 0.43L69.77 0.43Q66.93 0.43 64.88-0.78Q62.83-2.00 61.74-4.23Q60.64-6.45 60.64-9.56L60.64-9.56Q60.64-12.66 61.74-14.92Q62.83-17.17 64.88-18.39Q66.93-19.60 69.77-19.60L69.77-19.60Q72.63-19.60 74.68-18.39Q76.73-17.17 77.83-14.92Q78.92-12.66 78.92-9.56L78.92-9.56Q78.92-6.45 77.83-4.23Q76.73-2.00 74.68-0.78Q72.63 0.43 69.77 0.43ZM69.77-2.62L69.77-2.62Q72.39-2.62 73.85-4.44Q75.30-6.26 75.30-9.56L75.30-9.56Q75.30-12.85 73.85-14.70Q72.39-16.55 69.77-16.55L69.77-16.55Q67.20-16.55 65.73-14.70Q64.26-12.85 64.26-9.56L64.26-9.56Q64.26-6.26 65.73-4.44Q67.20-2.62 69.77-2.62ZM87.37 0L83.86 0L83.86-19.17L91.88-19.17Q93.96-19.17 95.47-18.47Q96.98-17.77 97.82-16.47Q98.66-15.17 98.66-13.42L98.66-13.42Q98.66-11.69 97.70-10.49Q96.74-9.29 95.34-8.86L95.34-8.86Q98.09-8.45 98.33-5.54L98.33-5.54L98.82 0L95.26 0L94.85-5.02Q94.77-6.18 94.12-6.71Q93.47-7.24 91.96-7.24L91.96-7.24L87.37-7.24L87.37 0ZM87.37-16.12L87.37-10.31L91.67-10.31Q93.23-10.31 94.14-11.06Q95.04-11.80 95.04-13.20L95.04-13.20Q95.04-14.61 94.12-15.36Q93.20-16.12 91.50-16.12L91.50-16.12L87.37-16.12ZM106.11 0L102.44 0L109.35-19.17L113.64-19.17L120.56 0L116.88 0L115.29-4.54L107.70-4.54L106.11 0ZM111.51-15.63L108.73-7.53L114.26-7.53L111.51-15.63Z";

type Tone = "brand" | "mono";

interface MarkProps extends React.SVGProps<SVGSVGElement> {
  /** "brand" keeps the teal rise; "mono" renders everything in currentColor. */
  tone?: Tone;
  title?: string;
}

function MarkPaths({ tone }: { tone: Tone }) {
  return (
    <>
      <path d={MARK_BASE} fill="currentColor" />
      <path d={MARK_RISE} fill={tone === "brand" ? "var(--brand-teal)" : "currentColor"} />
    </>
  );
}

/** Standalone symbol. Color follows currentColor; size with className (e.g. size-8). */
export function NexoraMark({ tone = "brand", title = "Nexora", className, ...props }: MarkProps) {
  return (
    <svg viewBox="0 0 48 48" role="img" aria-label={title} className={cn("shrink-0", className)} {...props}>
      <g transform={MARK_CENTER}>
        <MarkPaths tone={tone} />
      </g>
    </svg>
  );
}

/** Primary horizontal lockup: symbol + NEXORA wordmark. Size with a height class (e.g. h-7). */
export function NexoraLogo({ tone = "brand", title = "Nexora", className, ...props }: MarkProps) {
  return (
    <svg viewBox="0 0 181 48" role="img" aria-label={title} className={cn("h-7 w-auto shrink-0", className)} {...props}>
      <MarkPaths tone={tone} />
      <path transform="translate(50.4 33.59)" d={WORDMARK} fill="currentColor" />
    </svg>
  );
}

/** App-icon tile (navy square, light symbol). Used for favicons and workspace avatars. */
export function NexoraAppIcon({ className, title = "Nexora", ...props }: Omit<MarkProps, "tone">) {
  return (
    <svg viewBox="0 0 48 48" role="img" aria-label={title} className={cn("shrink-0", className)} {...props}>
      <rect width="48" height="48" rx="11" fill="var(--brand-navy)" />
      <g transform="translate(24 24) scale(.66) translate(-25.2 -23)">
        <path d={MARK_BASE} fill="var(--brand-cloud)" />
        <path d={MARK_RISE} fill="var(--brand-teal)" />
      </g>
    </svg>
  );
}
