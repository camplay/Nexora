import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { NexoraAppIcon, NexoraLogo, NexoraMark } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ComponentDemos } from "./component-demos";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

const brandColors = [
  { name: "Midnight navy", hex: "#0B1220", role: "Foundation. Text, primary buttons, dark surfaces.", className: "bg-brand-navy", dark: true },
  { name: "Dark slate", hex: "#192733", role: "Raised dark surfaces, workspace avatars.", className: "bg-brand-slate", dark: true },
  { name: "Teal", hex: "#00D4B4", role: "Active states, highlights, key interactions. Never body text on white.", className: "bg-brand-teal" },
  { name: "Electric blue", hex: "#3B82F6", role: "Secondary actions, links, chart series.", className: "bg-brand-blue", dark: true },
  { name: "Cloud white", hex: "#F8FAFC", role: "Foundation. App background, text on dark.", className: "bg-brand-cloud border" },
  { name: "Slate gray", hex: "#64748B", role: "Secondary text, icons, subtle labels.", className: "bg-brand-gray", dark: true },
];

const semantic = [
  ["background", "bg-background border"],
  ["card", "bg-card border"],
  ["muted", "bg-muted"],
  ["border", "bg-border"],
  ["primary", "bg-primary"],
  ["highlight", "bg-highlight"],
  ["info", "bg-info"],
  ["success", "bg-success"],
  ["warning", "bg-warning"],
  ["destructive", "bg-destructive"],
] as const;

const typeScale = [
  { token: "text-display", spec: "36 / 40 · 600 · −3%", sample: "Your Business. Better Connected." },
  { token: "text-title", spec: "24 / 32 · 600 · −2%", sample: "Upcoming appointments" },
  { token: "text-heading", spec: "18 / 26 · 600 · −1%", sample: "Lead pipeline" },
  { token: "text-body", spec: "14 / 22 · 400", sample: "Every customer, their history, notes and tags in one place." },
  { token: "text-label", spec: "13 / 20 · 500", sample: "Website visitors" },
  { token: "text-caption", spec: "12 / 16 · 400", sample: "Last 30 days · updated 4 min ago" },
  { token: "text-overline", spec: "11 / 16 · 500 · +8% · uppercase", sample: "CUSTOMERS" },
];

const logoFiles = [
  ["Primary (light backgrounds)", "nexora-logo-primary.svg"],
  ["Primary (dark backgrounds)", "nexora-logo-on-dark.svg"],
  ["One-color dark", "nexora-logo-dark.svg"],
  ["One-color white", "nexora-logo-white.svg"],
  ["Symbol", "nexora-icon.svg"],
  ["Symbol on dark", "nexora-icon-on-dark.svg"],
  ["App icon / favicon", "nexora-app-icon.svg"],
];

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 border-t py-12 first:border-t-0">
      <h2 className="text-title">{title}</h2>
      <p className="mt-1 max-w-2xl text-body text-muted-foreground">{description}</p>
      <div className="mt-8">{children}</div>
    </section>
  );
}

export default function DesignSystemPage() {
  // Internal reference for building the app; not shown on the live site.
  if (process.env.VERCEL_ENV === "production") notFound();
  return (
    <TooltipProvider>
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-6">
          <Link href="/" className="text-foreground">
            <NexoraLogo className="h-6" />
          </Link>
          <Badge variant="muted">Design system</Badge>
          <nav className="ml-auto hidden gap-5 text-label text-muted-foreground md:flex">
            {["logo", "color", "type", "tokens", "components"].map((s) => (
              <a key={s} href={`#${s}`} className="capitalize hover:text-foreground">
                {s}
              </a>
            ))}
          </nav>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 pb-24">
        <Section
          id="logo"
          title="Logo"
          description="A solid geometric N: a stem and diagonal in navy, and a forward-leaning teal stroke that rises above where it started. It reads as an N, as a path moving forward, and as growth."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex h-56 items-center justify-center rounded-xl border bg-white">
              <NexoraLogo className="h-14 text-brand-navy" />
            </div>
            <div className="flex h-56 items-center justify-center rounded-xl bg-brand-navy">
              <NexoraLogo className="h-14 text-brand-cloud" />
            </div>
            <div className="grid grid-cols-3 gap-4 md:col-span-2">
              <div className="flex h-40 items-center justify-center rounded-xl border bg-white">
                <NexoraMark className="size-20 text-brand-navy" />
              </div>
              <div className="flex h-40 items-center justify-center rounded-xl bg-brand-slate">
                <NexoraMark className="size-20 text-brand-cloud" />
              </div>
              <div className="flex h-40 items-end justify-center gap-5 rounded-xl border bg-card pb-10">
                <NexoraAppIcon className="size-16" />
                <NexoraAppIcon className="size-10" />
                <NexoraAppIcon className="size-6" />
                <NexoraAppIcon className="size-4" />
              </div>
            </div>
            <div className="flex h-28 items-center justify-center rounded-xl border bg-white">
              <NexoraLogo tone="mono" className="h-9 text-brand-navy" />
            </div>
            <div className="flex h-28 items-center justify-center rounded-xl bg-brand-navy">
              <NexoraLogo tone="mono" className="h-9 text-white" />
            </div>
          </div>
          <div className="mt-6 grid gap-x-8 gap-y-2 text-body sm:grid-cols-2">
            {logoFiles.map(([label, file]) => (
              <a key={file} href={`/brand/${file}`} download className="flex items-center gap-2 text-info-ink hover:underline">
                <Download className="size-4" /> {label} <span className="text-caption text-muted-foreground">{file}</span>
              </a>
            ))}
          </div>
          <ul className="mt-6 grid gap-2 text-label text-muted-foreground sm:grid-cols-2">
            <li>Clear space: the width of the teal stroke (⅛ of the symbol height) on every side.</li>
            <li>Minimum size: symbol 16px, horizontal logo 88px wide.</li>
            <li>Wordmark: Geist SemiBold, tracked +6%, outlined to paths.</li>
            <li>Teal appears only in the rising stroke. One-color versions drop it.</li>
          </ul>
        </Section>

        <Section
          id="color"
          title="Color"
          description="Navy and white carry the interface. Teal marks what is active or most important; blue handles secondary actions and data."
        >
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
            {brandColors.map((c) => (
              <div key={c.hex} className="overflow-hidden rounded-xl border bg-card">
                <div className={`flex h-24 items-end p-3 ${c.className}`}>
                  <span className={`font-mono text-caption ${c.dark ? "text-white/80" : "text-brand-navy/70"}`}>{c.hex}</span>
                </div>
                <div className="p-3">
                  <p className="text-label font-semibold">{c.name}</p>
                  <p className="mt-0.5 text-caption text-muted-foreground">{c.role}</p>
                </div>
              </div>
            ))}
          </div>
          <h3 className="mt-10 text-heading">Semantic tokens</h3>
          <p className="mt-1 text-label text-muted-foreground">Components use these. Toggle the theme to see each mode&apos;s values.</p>
          <div className="mt-4 grid grid-cols-5 gap-3 md:grid-cols-10">
            {semantic.map(([name, cls]) => (
              <div key={name} className="flex flex-col gap-1.5">
                <span className={`h-12 rounded-lg ${cls}`} />
                <span className="truncate font-mono text-[0.6875rem] text-muted-foreground">{name}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section id="type" title="Typography" description="Geist Sans for interface text, Geist Mono for codes and IDs. Tabular numbers for every metric.">
          <div className="divide-y rounded-xl border bg-card">
            {typeScale.map((t) => (
              <div key={t.token} className="grid gap-2 px-5 py-4 md:grid-cols-[12rem_1fr] md:items-baseline">
                <div>
                  <p className="font-mono text-caption">{t.token}</p>
                  <p className="text-caption text-muted-foreground">{t.spec}</p>
                </div>
                <p className={t.token === "text-overline" ? `${t.token} font-medium uppercase text-muted-foreground` : t.token}>{t.sample}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section id="tokens" title="Spacing, radius, elevation" description="A 4px grid, five radii and borders before shadows. Breakpoints: sm 640, md 768 (tablet), lg 1024 (laptop), xl 1280, 2xl 1536.">
          <div className="grid gap-6 md:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Spacing</CardTitle>
                <CardDescription>4 · 8 · 12 · 16 · 24 · 32 · 48</CardDescription>
              </CardHeader>
              <CardContent className="flex items-end gap-2">
                {[1, 2, 3, 4, 6, 8, 12].map((n) => (
                  <span key={n} className="bg-chart-1/80 rounded-sm" style={{ width: n * 4, height: n * 4 }} />
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Radius</CardTitle>
                <CardDescription>sm 6 · md 8 · lg 10 · xl 14 · 2xl 18</CardDescription>
              </CardHeader>
              <CardContent className="flex items-end gap-3">
                {["rounded-sm", "rounded-md", "rounded-lg", "rounded-xl", "rounded-2xl"].map((r) => (
                  <span key={r} className={`size-10 border-2 border-foreground/70 ${r}`} />
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Elevation</CardTitle>
                <CardDescription>xs · card · popover · dialog</CardDescription>
              </CardHeader>
              <CardContent className="flex items-end gap-4">
                {["shadow-xs", "shadow-card", "shadow-popover", "shadow-dialog"].map((s) => (
                  <span key={s} className={`size-10 rounded-lg border bg-card ${s}`} />
                ))}
              </CardContent>
            </Card>
          </div>
        </Section>

        <Section id="components" title="Components" description="shadcn/ui primitives restyled with Nexora tokens. Every screen is built from these.">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Buttons</CardTitle>
                <CardDescription>Navy for the main action, teal for the one action that matters most, blue for secondary.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button>Save changes</Button>
                <Button variant="highlight">Publish site</Button>
                <Button variant="secondary">Send reminder</Button>
                <Button variant="outline">Export</Button>
                <Button variant="ghost">Cancel</Button>
                <Button variant="destructive">Delete contact</Button>
                <Button variant="link">View details</Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Status indicators</CardTitle>
                <CardDescription>Always a dot and a label, never color alone.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <StatusBadge tone="success">Confirmed</StatusBadge>
                <StatusBadge tone="warning">Pending</StatusBadge>
                <StatusBadge tone="info">Rescheduled</StatusBadge>
                <StatusBadge tone="danger">Cancelled</StatusBadge>
                <StatusBadge tone="active">Live</StatusBadge>
                <StatusBadge tone="neutral">Draft</StatusBadge>
                <Badge variant="highlight">New</Badge>
                <Badge variant="info">SMS</Badge>
                <Badge variant="muted">HOA</Badge>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Form fields</CardTitle>
                <CardDescription>Visible labels, hints below, errors that say how to fix it.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <Field label="Business name" htmlFor="ds-name">
                  <Input id="ds-name" defaultValue="Ridgeline Lawn & Landscape" />
                </Field>
                <Field label="Phone" htmlFor="ds-phone" error="Enter a 10-digit US number, e.g. 208-555-0134.">
                  <Input id="ds-phone" defaultValue="208-555" aria-invalid aria-describedby="ds-phone-error" />
                </Field>
                <Field label="SEO title" htmlFor="ds-seo" hint="Shown in Google results. 50–60 characters works best." className="sm:col-span-2">
                  <Input id="ds-seo" defaultValue="Lawn Care & Landscaping in Boise, ID | Ridgeline" />
                </Field>
                <Field label="Meta description" htmlFor="ds-meta" className="sm:col-span-2">
                  <Textarea id="ds-meta" defaultValue="Weekly mowing, aeration, cleanups and sprinkler service across the Treasure Valley. Free estimates." />
                </Field>
              </CardContent>
            </Card>
            <ComponentDemos />
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Table</CardTitle>
                <CardDescription>Dense but calm: muted headers, row hover, status in its own column.</CardDescription>
              </CardHeader>
              <CardContent className="px-2 pb-2 pt-3">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Customer</TableHead>
                      <TableHead>Service</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Value</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[
                      ["Priya Shah", "Sprinkler winterization", "Dec 7, 1:30 PM", "success", "Confirmed", "$95"],
                      ["Daniel Okafor", "Fall cleanup", "Dec 7, 3:00 PM", "warning", "Pending", "$240"],
                      ["Hannah Lee", "Snow removal estimate", "Dec 9, 11:15 AM", "info", "Rescheduled", "—"],
                    ].map(([c, s, d, tone, label, v]) => (
                      <TableRow key={c}>
                        <TableCell className="font-medium">{c}</TableCell>
                        <TableCell className="text-muted-foreground">{s}</TableCell>
                        <TableCell className="tabular">{d}</TableCell>
                        <TableCell>
                          <StatusBadge tone={tone as "success" | "warning" | "info"}>{label}</StatusBadge>
                        </TableCell>
                        <TableCell className="text-right tabular">{v}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </Section>
      </main>
    </TooltipProvider>
  );
}
