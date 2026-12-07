# Nexora

**Your Business. Better Connected.** Websites, CRM, scheduling and messaging for growing local businesses.

## Stack

Next.js 16 (App Router, Cache Components) · React 19 · TypeScript · Tailwind CSS v4 · shadcn/ui (Radix) · pnpm

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm build && pnpm lint
```

## Where things live

| Path | What |
| --- | --- |
| `src/app/globals.css` | Design tokens: brand palette, semantic colors (light + dark), type scale, radius, shadows, breakpoints |
| `src/components/brand` | Logo, symbol and app icon as React components |
| `public/brand` | Logo files (SVG): primary, on-dark, one-color dark/white, symbol, app icon |
| `src/components/ui` | shadcn/ui primitives restyled with Nexora tokens |
| `src/components/shell` | App shell: sidebar, icon rail, top bar, mobile tab bar, ⌘K menu, page header, empty state |
| `src/components/dashboard` | Overview dashboard building blocks and their data types |
| `src/app/app/[tenant]` | Business dashboard routes |
| `src/app/design-system` | Living style guide (`/design-system`) |
| `src/lib/demo` | **Demo data only**, see below |

## Demo data

`src/lib/demo` holds a fictional workspace (`/app/ridgeline`) for design review. It is disabled when `VERCEL_ENV=production`, and anywhere with `NEXORA_DEMO_DATA=off`. Real workspaces resolve through `src/lib/workspace.ts`, which Phase 1 replaces with the Supabase tenant lookup. Delete `src/lib/demo` once live data is wired.
