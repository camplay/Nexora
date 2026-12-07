import { cn } from "@/lib/utils";

/**
 * NEXORA brand marks.
 *
 * The symbol is a single forward path: a rising stem, a connecting diagonal and
 * a teal stroke that climbs past the starting height. It reads as an "N", as
 * connected points and as progress. Geometry lives on a 48-unit grid and is
 * mirrored by the static files in /public/brand (generated from the same paths).
 */

const MARK_STEM = "M11 37V13l18 20";
const MARK_RISE = "M29 33l8-22";
const WORDMARK = "M4.62 0L1.76 0L1.76-15.62L5.10-15.62L11.84-3.87L11.84-15.62L14.70-15.62L14.70 0L11.26 0L4.62-11.42L4.62 0ZM30.89 0L20.20 0L20.20-15.62L30.71-15.62L30.71-13.13L23.06-13.13L23.06-9.06L30.45-9.06L30.45-6.60L23.06-6.60L23.06-2.49L30.89-2.49L30.89 0ZM37.55 0L34.23 0L39.49-7.83L34.28-15.62L37.62-15.62L41.25-10.01L44.79-15.62L48.11-15.62L42.92-7.88L48.18 0L44.86 0L41.21-5.70L37.55 0ZM58.83 0.35L58.83 0.35Q56.52 0.35 54.85-0.64Q53.17-1.63 52.28-3.44Q51.39-5.26 51.39-7.79L51.39-7.79Q51.39-10.32 52.28-12.15Q53.17-13.99 54.85-14.98Q56.52-15.97 58.83-15.97L58.83-15.97Q61.16-15.97 62.83-14.98Q64.50-13.99 65.39-12.15Q66.29-10.32 66.29-7.79L66.29-7.79Q66.29-5.26 65.39-3.44Q64.50-1.63 62.83-0.64Q61.16 0.35 58.83 0.35ZM58.83-2.13L58.83-2.13Q60.96-2.13 62.15-3.62Q63.34-5.10 63.34-7.79L63.34-7.79Q63.34-10.47 62.15-11.98Q60.96-13.49 58.83-13.49L58.83-13.49Q56.74-13.49 55.54-11.98Q54.34-10.47 54.34-7.79L54.34-7.79Q54.34-5.10 55.54-3.62Q56.74-2.13 58.83-2.13ZM73.83 0L70.97 0L70.97-15.62L77.51-15.62Q79.20-15.62 80.43-15.05Q81.66-14.48 82.35-13.42Q83.03-12.36 83.03-10.93L83.03-10.93Q83.03-9.53 82.25-8.55Q81.47-7.57 80.32-7.22L80.32-7.22Q82.57-6.89 82.76-4.51L82.76-4.51L83.16 0L80.26 0L79.93-4.09Q79.86-5.04 79.33-5.47Q78.80-5.90 77.57-5.90L77.57-5.90L73.83-5.90L73.83 0ZM73.83-13.13L73.83-8.40L77.33-8.40Q78.61-8.40 79.34-9.01Q80.08-9.61 80.08-10.76L80.08-10.76Q80.08-11.90 79.33-12.52Q78.58-13.13 77.20-13.13L77.20-13.13L73.83-13.13ZM89.76 0L86.77 0L92.40-15.62L95.90-15.62L101.53 0L98.54 0L97.24-3.70L91.06-3.70L89.76 0ZM94.16-12.74L91.89-6.14L96.40-6.14L94.16-12.74Z";

type Tone = "brand" | "mono";

interface MarkProps extends React.SVGProps<SVGSVGElement> {
  /** "brand" keeps the teal rise; "mono" renders everything in currentColor. */
  tone?: Tone;
  title?: string;
}

function MarkPaths({ tone }: { tone: Tone }) {
  return (
    <>
      <path d={MARK_STEM} stroke="currentColor" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <path
        d={MARK_RISE}
        stroke={tone === "brand" ? "var(--brand-teal)" : "currentColor"}
        strokeWidth={5}
        strokeLinecap="round"
        fill="none"
      />
    </>
  );
}

/** Standalone symbol. Color follows currentColor; size with className (e.g. size-8). */
export function NexoraMark({ tone = "brand", title = "Nexora", className, ...props }: MarkProps) {
  return (
    <svg viewBox="0 0 48 48" role="img" aria-label={title} className={cn("shrink-0", className)} {...props}>
      <MarkPaths tone={tone} />
    </svg>
  );
}

/** Primary horizontal lockup: symbol + NEXORA wordmark. Size with a height class (e.g. h-7). */
export function NexoraLogo({ tone = "brand", title = "Nexora", className, ...props }: MarkProps) {
  return (
    <svg viewBox="0 0 157 48" role="img" aria-label={title} className={cn("h-7 w-auto shrink-0", className)} {...props}>
      <MarkPaths tone={tone} />
      <path transform="translate(49 31.81)" d={WORDMARK} fill="currentColor" />
    </svg>
  );
}

/** App-icon tile (navy square, light symbol). Used for favicons and workspace avatars. */
export function NexoraAppIcon({ className, title = "Nexora", ...props }: Omit<MarkProps, "tone">) {
  return (
    <svg viewBox="0 0 48 48" role="img" aria-label={title} className={cn("shrink-0", className)} {...props}>
      <rect width="48" height="48" rx="11" fill="var(--brand-navy)" />
      <g transform="translate(24 24) scale(.74) translate(-24 -24)" color="var(--brand-cloud)">
        <path d={MARK_STEM} stroke="currentColor" strokeWidth={5.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <path d={MARK_RISE} stroke="var(--brand-teal)" strokeWidth={5.6} strokeLinecap="round" fill="none" />
      </g>
    </svg>
  );
}
