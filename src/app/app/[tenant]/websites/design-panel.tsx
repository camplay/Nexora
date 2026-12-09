"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FONT_FAMILIES } from "@/site-engine/fonts";
import { FONT_CHOICES, FONT_PAIRS, PALETTES, contrastText, readabilityWarnings, type FontKey, type SiteTheme } from "@/site-engine/theme";
import { cn } from "@/lib/utils";
import { saveDesignAction } from "./actions";
import { selectClass } from "./forms";
import { ImagePicker } from "./image-picker";
import { useAutosave, useLiveEditor } from "./live-preview";

type Colors = SiteTheme["colors"];
const COLOR_LABELS: [keyof Colors, string][] = [
  ["primary", "Main color (buttons, links)"],
  ["accent", "Accent"],
  ["background", "Page background"],
  ["surface", "Soft background (alternate sections)"],
  ["text", "Text"],
  ["dark", "Dark sections and footer"],
];
const same = (a: Colors, b: Colors) => (Object.keys(a) as (keyof Colors)[]).every((k) => a[k].toLowerCase() === b[k].toLowerCase());
const RADIUS_PX = { none: 0, small: 4, medium: 8, large: 14 } as const;

/**
 * The look of the whole site, chosen visually. Every change shows in the live preview at once
 * and saves on its own, like page edits. Publishing makes it live.
 */
export function DesignPanel({ slug, siteId, theme: initial, editable }: { slug: string; siteId: string; theme: SiteTheme; editable: boolean }) {
  const live = useLiveEditor();
  const [theme, setTheme] = useState(initial);
  const save = useCallback((t: SiteTheme) => {
    const form = new FormData();
    form.set("slug", slug);
    form.set("siteId", siteId);
    for (const [k, v] of Object.entries(t.colors)) form.set(`color_${k}`, v);
    form.set("font_heading", t.fonts.heading);
    form.set("font_body", t.fonts.body);
    form.set("radius", t.radius);
    form.set("buttonStyle", t.buttonStyle);
    form.set("logoUrl", t.logoUrl);
    return saveDesignAction({}, form);
  }, [slug, siteId]);
  const { status, touch } = useAutosave({ key: "design", value: theme, save, enabled: editable });

  const setDraft = live?.setDraft;
  useEffect(() => { setDraft?.({ theme }); }, [theme, setDraft]);

  const change = (patch: Partial<SiteTheme>) => {
    const next = { ...theme, ...patch };
    setTheme(next);
    touch(next);
  };
  const setColor = (k: keyof Colors, v: string) => {
    const colors = { ...theme.colors, [k]: v };
    // Half-typed hex values stay local until they are valid, so the preview never flickers.
    setTheme({ ...theme, colors });
    if (/^#[0-9a-f]{6}$/i.test(v)) touch({ ...theme, colors });
  };
  const warnings = readabilityWarnings(theme.colors);
  const pair = FONT_PAIRS.find((p) => p.heading === theme.fonts.heading && p.body === theme.fonts.body);

  return (
    <fieldset disabled={!editable} className="grid gap-8">
      <legend className="sr-only">Design</legend>
      <p className="text-label text-muted-foreground">Colors, fonts and logo for every page of your site. Changes show in the preview right away.</p>
      {status.state === "error" && <p role="alert" className="text-label text-destructive">{status.message}</p>}

      <section className="grid gap-3" aria-labelledby="design-colors">
        <h3 id="design-colors" className="text-heading">Colors</h3>
        <div className="grid grid-cols-2 gap-2">
          {PALETTES.map((p) => {
            const active = same(p.colors, theme.colors);
            return (
              <button
                key={p.key}
                type="button"
                aria-pressed={active}
                onClick={() => change({ colors: p.colors })}
                className={cn("grid gap-2 rounded-lg border bg-card p-2 text-left transition-colors hover:border-info focus-visible:outline-2 focus-visible:outline-ring", active && "border-info ring-1 ring-info")}
              >
                <span className="flex h-8 overflow-hidden rounded-md border" aria-hidden>
                  <span className="flex-[3]" style={{ background: p.colors.primary }} />
                  <span className="flex-[2]" style={{ background: p.colors.accent }} />
                  <span className="flex-[2]" style={{ background: p.colors.surface }} />
                  <span className="flex-[2]" style={{ background: p.colors.dark }} />
                </span>
                <span className="flex items-center justify-between gap-1 text-label">
                  <span className="truncate"><span className="font-medium">{p.label.split(" (")[0]}</span><span className="text-muted-foreground"> {p.label.includes("(") ? `(${p.label.split(" (")[1]}` : ""}</span></span>
                  {active && <Check className="size-4 shrink-0 text-info" aria-hidden />}
                </span>
              </button>
            );
          })}
        </div>
        <details className="group rounded-lg border">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between px-3 text-label font-medium [&::-webkit-details-marker]:hidden">
            Fine-tune colors
            <span className="flex gap-0.5" aria-hidden>{Object.values(theme.colors).map((c, i) => <span key={i} className="size-3.5 rounded-full border" style={{ background: c }} />)}</span>
          </summary>
          <div className="grid gap-4 border-t p-3 @container">
            {COLOR_LABELS.map(([k, label]) => (
              <div key={k} className="grid gap-1.5">
                <Label htmlFor={`color-${k}`}>{label}</Label>
                <div className="flex items-center gap-2">
                  <input type="color" aria-label={`${label}, color picker`} value={/^#[0-9a-f]{6}$/i.test(theme.colors[k]) ? theme.colors[k] : "#000000"} onChange={(e) => setColor(k, e.target.value)} className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-input bg-card p-1" />
                  <Input id={`color-${k}`} value={theme.colors[k]} onChange={(e) => setColor(k, e.target.value.trim())} maxLength={7} className="font-mono" />
                </div>
              </div>
            ))}
          </div>
        </details>
        {warnings.length > 0 && (
          <div role="status" className="grid gap-1.5 rounded-md border border-warning/40 bg-warning-subtle p-3 text-label">
            {warnings.map((w) => <p key={w} className="flex gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />{w}</p>)}
          </div>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="design-fonts">
        <h3 id="design-fonts" className="text-heading">Fonts</h3>
        <div className="grid grid-cols-2 gap-2">
          {FONT_PAIRS.map((p) => {
            const active = pair?.key === p.key;
            return (
              <button
                key={p.key}
                type="button"
                aria-pressed={active}
                onClick={() => change({ fonts: { heading: p.heading, body: p.body } })}
                className={cn("grid gap-1 rounded-lg border bg-card p-3 text-left transition-colors hover:border-info focus-visible:outline-2 focus-visible:outline-ring", active && "border-info ring-1 ring-info")}
              >
                <span className="truncate text-xl font-bold leading-tight" style={{ fontFamily: FONT_FAMILIES[p.heading] }}>Aa Headline</span>
                <span className="truncate text-label text-muted-foreground" style={{ fontFamily: FONT_FAMILIES[p.body] }}>Body text for your story.</span>
                <span className="mt-1 flex items-center justify-between text-caption font-medium">{p.label}{active && <Check className="size-4 text-info" aria-hidden />}</span>
              </button>
            );
          })}
        </div>
        <details className="rounded-lg border">
          <summary className="flex min-h-10 cursor-pointer list-none items-center px-3 text-label font-medium [&::-webkit-details-marker]:hidden">Choose fonts yourself</summary>
          <div className="grid gap-4 border-t p-3 sm:grid-cols-2">
            {(["heading", "body"] as const).map((k) => (
              <div key={k} className="grid gap-1.5">
                <Label htmlFor={`font-${k}`}>{k === "heading" ? "Headings" : "Body text"}</Label>
                <select id={`font-${k}`} className={selectClass} value={theme.fonts[k]} onChange={(e) => change({ fonts: { ...theme.fonts, [k]: e.target.value as FontKey } })}>
                  {Object.entries(FONT_CHOICES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
              </div>
            ))}
          </div>
        </details>
      </section>

      <section className="grid gap-3" aria-labelledby="design-shape">
        <h3 id="design-shape" className="text-heading">Shape</h3>
        <div className="grid gap-1.5">
          <span className="text-label font-medium" id="corners-label">Corners</span>
          <div role="group" aria-labelledby="corners-label" className="grid grid-cols-4 gap-2">
            {(["none", "small", "medium", "large"] as const).map((r) => (
              <Choice key={r} active={theme.radius === r} onClick={() => change({ radius: r })} label={{ none: "Square", small: "Slight", medium: "Rounded", large: "Very round" }[r]}>
                <span className="block size-7 border-2 border-foreground/60 bg-muted" style={{ borderRadius: RADIUS_PX[r] }} aria-hidden />
              </Choice>
            ))}
          </div>
        </div>
        <div className="grid gap-1.5">
          <span className="text-label font-medium" id="buttons-label">Buttons</span>
          <div role="group" aria-labelledby="buttons-label" className="grid grid-cols-3 gap-2">
            {(["solid", "pill", "outline"] as const).map((b) => (
              <Choice key={b} active={theme.buttonStyle === b} onClick={() => change({ buttonStyle: b })} label={{ solid: "Solid", pill: "Pill", outline: "Outline" }[b]}>
                <span
                  aria-hidden
                  className="inline-flex h-7 items-center px-3 text-caption font-semibold"
                  style={{
                    borderRadius: b === "pill" ? 999 : RADIUS_PX[theme.radius],
                    background: b === "outline" ? "transparent" : theme.colors.primary,
                    color: b === "outline" ? theme.colors.primary : contrastText(theme.colors.primary),
                    border: `2px solid ${theme.colors.primary}`,
                  }}
                >
                  Book now
                </span>
              </Choice>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-3" aria-labelledby="design-logo">
        <h3 id="design-logo" className="text-heading">Logo</h3>
        <ImagePicker id="logoUrl" value={theme.logoUrl} onChange={(url) => change({ logoUrl: url })} slug={slug} disabled={!editable} />
        <p className="text-caption text-muted-foreground">Upload your logo, pick one from your library, or leave it empty to show your business name.</p>
      </section>
    </fieldset>
  );
}

function Choice({ active, onClick, label, children }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn("grid justify-items-center gap-1.5 rounded-lg border bg-card px-1 py-2 text-caption font-medium transition-colors hover:border-info focus-visible:outline-2 focus-visible:outline-ring", active && "border-info ring-1 ring-info")}
    >
      {children}
      {label}
    </button>
  );
}
