# Repository audit (2026-12-09)

Audit of `main` at 905d458 (PRs 1 to 24 merged), done before the Command Center 1.0 work.
Status words: **Done** (built, tested, in production), **Partial** (works, but a named piece is
missing), **Demo only** (sample data, not shown to real businesses), **Missing**.

## Baseline checks (run 2026-12-09 on 905d458)

| Check | Result |
| --- | --- |
| `pnpm typecheck` | Pass |
| `pnpm lint` | Pass |
| `pnpm test` (Vitest) | 24 files, 206 tests, all pass |
| `pnpm test:db` (all migrations on Postgres 16 + 13 SQL suites) | All pass, including tenant isolation |
| `pnpm build` (with placeholder public env) | Pass. 49 prerendered route shells, all dashboard routes are Partial Prerender |

## Stack

- Next.js 16.5 (App Router, Cache Components, Partial Prefetching, Turbopack), React 19.3, TypeScript, Tailwind v4.
- Supabase: Postgres with RLS on every tenant table, Supabase Auth (email + password, admin MFA), Storage (`site-media`), pg_cron + pg_net for the automation runner.
- Vercel (functions run in `pdx1`; Supabase is in `us-west-1`), three daily crons.
- Anthropic SDK behind one gateway (`src/server/ai/gateway.ts`) with a credit wallet.
- Twilio (code ready, sends simulated until a number exists). Stripe not started (waits on the LLC).

## Code layout

| Path | Role |
| --- | --- |
| `src/app/app/[tenant]/*` | Business dashboard (one route group per module) |
| `src/app/admin/*` | Platform admin console (tenants, impersonation, audit, AI economics, demo) |
| `src/app/sites/[key]`, `preview`, `editor-frame` | Public client websites, draft preview, live editor frame |
| `src/app/api/*` | Public form/booking/view beacons, Twilio webhooks, cron jobs |
| `src/server/services/*` | Business services (CRM, booking, messaging, sites, automations, AI, reports). Run as the signed-in user so RLS applies |
| `src/server/ai/*` | AI gateway, wallet, action executor, prompt context retrievers |
| `src/server/jobs/*` | Background jobs (automations, reminders, AI maintenance, weekly insights) |
| `src/lib/*` | Pure, shared rules and formatting (zod schemas, metric maths) used by server and client |
| `src/site-engine/*` | Data-driven website renderer (sections, themes, registry, templates) |
| `src/components/{ui,shell,charts,forms}` | Design system primitives and app shell |
| `supabase/migrations`, `supabase/tests` | 21 migrations; SQL test suites run by `scripts/test-db.sh` |

## Module status

| Module | Status | Notes |
| --- | --- | --- |
| Auth, tenants, roles, invites, impersonation | Done | Owner/admin/staff/viewer; audited impersonation; admin MFA (aal2) |
| CRM: contacts, tags, notes, tasks | Done | Contact page has a timeline of `activities` only |
| Lead pipeline | Done | Board with drag and drop, custom stages |
| Website engine + live editor | Done | Templates, live preview, readiness checklist, media library, domains |
| Website contact form | Done | Turnstile optional; owner email waits on Resend |
| Booking | Done | Services, hours, blocked days, public widget, customer manage link |
| Texting (SMS) | Partial | Built and tested in test mode; no Twilio number yet |
| Automations | Done | Triggers, waits, texts, tasks, tags, stage moves, Ask AI step; pg_cron runner |
| Analytics | Done | Website visits (cookieless), lead/booking trends, attribution in marketing PR 21 |
| AI gateway + credits | Done | Reserve, settle, per-feature limits, platform kill switch |
| AI actions, approvals, autonomy | Done | 13 action types (8 available), per-type mode + daily limit, expiry, idempotency |
| AI assistant (Ask) | Partial | A page under AI; not reachable from the rest of the app |
| AI insights, reports, plan my day | Done | Owners/admins; weekly background run |
| Demo business (Sawtooth) | Done | Real tenant flagged `is_demo`, loaded from /admin/demo |
| **Overview (tenant home)** | **Missing for real businesses** | Shows "No activity yet" for every real tenant. The full dashboard exists only for the static `/app/ridgeline` design demo with hard-coded numbers |
| Notifications | Missing | No in-app notification centre; only owner SMS alerts |
| Unified customer timeline | Partial | Messages and appointments are not merged into the contact timeline |
| Onboarding (self-serve) | Missing | Plan written, on hold by Cameron |
| Billing (Stripe) | Missing | Waits on the LLC |
| Industry templates / terminology / custom fields | Partial | Website templates per trade exist; CRM wording and fields are fixed |
| SEO Manager | Partial | Per-page SEO lives in the editor; the SEO page is a placeholder |
| Settings: notifications, billing, integrations | Missing | Placeholder copy |
| Marketing (PR 21) | Paused | Open PR, its SQL is live; not merged on purpose |

## Findings

### Performance
1. **Overview ships Recharts to every business** (111 KB gzipped) although real businesses only see an empty state. Recharts is used nowhere else.
2. **supabase-js is in the browser bundle of five website screens** (67 KB gzipped) only to upload an image, which happens rarely.
3. **Public client websites load zod** (31 KB gzipped) because the contact form imports one constant from a module that also holds the zod schema. This directly costs customer sites on Lighthouse.
4. **No `loading.tsx` anywhere.** Pages await data inside the layout's Suspense boundary, so a click in the sidebar gives no feedback until the next page's data has arrived, and a cold load shows only the shell skeleton.
5. **Request waterfall for every dashboard page:** Auth check, then profile, then tenant, then membership, then page data: four sequential round trips before the page's own queries start. Tenant and membership can be one query, and run alongside the profile read.
6. Lists are capped (200 contacts, 1,000 leads per board, 1,000 appointments) rather than paginated. Fine at current size; real pagination is Milestone 2 work for contacts.

### Design and UX
1. Three copies of the same period picker (Analytics, AI insights, admin AI) and two slightly different tab bars (Appointments without a focus ring, AI with one).
2. The ⌘K menu only jumps between sections; it can't find a customer.
3. `notFound()` inside a dashboard page (for example a deleted contact) renders the global 404 outside the app shell, so the person loses the sidebar.
4. README phase list is out of date.

### Security (no must-fix items found)
- Every tenant table has RLS forced; services run as the user; service-role use is confined to webhooks, jobs and invitation sign-up. Tenant isolation SQL suite passes.
- Twilio webhooks check the signature; cron routes need `CRON_SECRET`; pg_cron calls use a secret stored in `app.job_secrets`.
- Only one `dangerouslySetInnerHTML` (JSON-LD, escaped by `jsonLdString`).
- Server Actions are protected against CSRF by Next.js's origin check; app routes send `frame-ancestors 'none'`.
- Open item carried over: leaked-password protection needs Supabase Pro.
- Noise: Supabase logs a "getSession() could be insecure" warning on admin requests because `mfa.getAuthenticatorAssuranceLevel()` reads the session after `getUser()` already verified it. Not a vulnerability; worth silencing later.
