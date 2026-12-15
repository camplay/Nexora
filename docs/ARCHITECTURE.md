# Architecture

How Nexora is put together today, and the rules new work follows. The audit behind it is in
[AUDIT.md](AUDIT.md); the plan is in [../ROADMAP.md](../ROADMAP.md).

## One app, four surfaces

A single Next.js 16 app serves:

| Surface | Routes | Who |
| --- | --- | --- |
| Business dashboard | `/app/[tenant]/*` | Members of one business |
| Platform admin | `/admin/*` | Platform admins (MFA required) |
| Client websites | `/sites/[key]/*` (any non-platform host is rewritten here by `src/proxy.ts`) | The public |
| Machine endpoints | `/api/*` | Website forms, booking widget, Twilio, cron, pg_cron |

## Layers

```
app/ (routes, pages, Server Actions)       presentation: reads params, checks role, renders
  └─ server/services/*                       business operations; one module per domain
       └─ Supabase (user client, RLS)         tenant isolation enforced in Postgres
server/jobs/*, server/integrations/*         background and webhook work (service role, narrow SQL functions)
server/ai/*                                  AI gateway, wallet, action executor, prompt context
lib/*                                        pure shared rules (zod schemas, maths, formatting); safe on client and server
components/{ui,shell,charts,dashboard}       design system and reusable UI
site-engine/*                                website renderer used by sites, preview and the editor frame
```

Rules:

1. **Pages never query tables directly** when a service exists; new reads go into a service in `src/server/services`. (Older pages that call Supabase inline are migrated as they are touched.)
2. **Every dashboard read runs as the signed-in user** (`createUserClient`). RLS is the security boundary; role checks in the app are for a clear message, not for safety.
3. **The service-role client** (`src/server/db/admin.ts`) is used only by webhooks, jobs, invitation sign-up and the AI settle step, and only to call narrow `security definer` functions that check their own inputs.
4. **Writes that cross tables or need locking** are SQL functions (booking, AI reserve/settle, automations). Simple single-table writes go through the user client.
5. **Shared rules live in `src/lib`** so the form (instant feedback) and the server (real check) use the same zod schema. Modules imported by client components must not pull in zod unless the component validates; constants go in small zod-free modules (see `src/lib/site-form-keys.ts`).
6. **No new tables without a reason** written in the migration header. Migrations are named `YYYYMMDDHHMMSS_name.sql`; check open PRs for timestamp clashes. Cameron applies them by pasting into the Supabase SQL editor, so each file must be safe to run once, in order.

## Tenant context and authorization

`getTenantContext(slug)` (`src/server/auth/tenant.ts`) resolves the business from the URL and
the caller's role (or an audited admin impersonation). It is wrapped in React `cache()`, so the
layout and the page share one lookup per request. Unknown or forbidden businesses return 404.
Server Actions call `requireTenantRole(slug, minRole, { write })`.

In Postgres, `app.can_read(tenant)` / `app.can_write(tenant, role)` / `app.has_tenant_role()`
back every policy. Suspended businesses are read-only.

## Rendering and loading

- Cache Components is on. Request-time data is read inside a Suspense boundary.
- `src/app/app/[tenant]/loading.tsx` and `src/app/admin/loading.tsx` give every screen an instant skeleton inside the shell while its data loads (and let Partial Prefetching show it before the click lands).
- `error.tsx` at the same levels shows a retry inside the shell. `not-found.tsx` under `/app/[tenant]` keeps the shell when a record is gone.
- Expensive client code (editors, charts, uploads) is loaded on demand. The Overview has no client charting library.

## Overview (tenant home)

`src/server/services/dashboard.ts` builds the home screen from live records only, each part in
its own Suspense boundary so a slow part never holds up the rest:

- **Today**: appointments today, unread conversations, overdue tasks, AI approvals waiting (staff and up).
- **Needs attention**: the actual records behind those numbers, newest or most overdue first.
- **Last 30 days** (owners and admins, from `business_metrics()` and `report_traffic()`): new leads, appointments booked, value won, website visits, each against the previous 30 days.
- **Pipeline**: open leads per stage.
- **Recent activity**: the business's latest timeline entries.
- **Get set up**: shown until the business has a published site, bookable services and its first contact.

No numbers are invented: an empty business sees zeros and set-up steps, never sample data.
Sample data lives only in the isolated Sawtooth demo business (`tenants.is_demo`).

## Background work

- pg_cron (every minute) calls `/api/jobs/automations` with a secret; Vercel crons run daily backstops for automations, SMS reminders and AI maintenance.
- Jobs use the service role and SQL functions that re-check tenant state. The daily AI job also writes weekly insights (Mondays) and morning briefings (businesses that turn them on).

## AI

See [AI_COMMAND_CENTER.md](AI_COMMAND_CENTER.md). In short: one gateway (`runAi`) that reserves
customer-funded credits before every call; a database registry of action types with per-business
modes (off, advisory, approval, autonomous) and daily limits; every action row records who or
what proposed, approved and ran it.

## Decisions log

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-09 | Overview built from parallel RLS reads, no new SQL | Indexes already cover every query; avoids a hand-pasted migration for Milestone 1 |
| 2026-12-09 | Retired the static `/app/ridgeline` dashboard and removed Recharts | Real demo data now lives in the Sawtooth demo business; Recharts was 111 KB gzipped for one demo screen |
| 2026-12-09 | Tenant and membership read in one query | Removes one sequential database round trip from every dashboard request |
| 2026-12-09 | Notifications are written by database triggers (`app.notify`), one row per person | Every source (website form, inbound text, online booking, AI approval, failing automation) already lands in Postgres; triggers catch them all without touching each code path, and per-person rows give each person their own read state and mutes. Unread rows with the same `dedupe_key` are updated instead of piling up |
| 2026-12-09 | Bell and sidebar counts refresh on navigation and tab focus, not by polling or Realtime | Cheap on Supabase and Vercel; good enough for a small team. Realtime can come later if people ask |
| 2026-12-09 | Contact timeline merged in the app from separate RLS reads, with a `(created_at, id)` cursor | No view or new SQL needed; each source keeps its own policy. Microsecond timestamps are compared as strings, not JS Dates, so paging never skips or repeats |
| 2026-12-13 | Assistant read tools as a second structured pass, not provider tool-use | The model answers or asks for up to 3 lookups in one JSON reply; Nexora runs them as the person (RLS) and asks once more. Each pass goes through `runAi`, so each is reserved and charged before Claude runs, and no provider-specific tool loop can run up cost |
| 2026-12-13 | Ask Nexora uses a route handler (`/api/ai/ask`), not a Server Action | Two AI passes can take up to 100 seconds; a Server Action would inherit the 60-second limit of whatever page it is called from. Same-origin JSON only |
| 2026-12-13 | "Needs a look" signals computed on read from existing tables; only dismissals are stored | Rules are cheap capped queries, always current, and need no job or table to keep in sync. A per-person `signal_dismissals` row hides one for the business's day |
| 2026-12-13 | Morning briefing rides the existing nightly AI job and `ai_reports` | No new cron (Vercel Hobby allows daily crons only); one row per business and local day enforced by a unique index, so a missed or repeated run can't write twice |
| 2026-12-13 | AI booking capped at approval | Booking changes a customer's day; a person always approves. The handler re-checks the time and the calendar's overlap constraint at run time |
| 2026-12-15 | Industry starter setups are a code registry applied as the signed-in admin | No new tables or functions: the same RLS as adding services and automations by hand, and the preview and apply step share one pure planner (`src/lib/industries.ts`), so they can't disagree. Automations are added switched off |
| 2026-12-15 | Custom field values live in `custom` jsonb on contacts and leads, keyed by field id | One read with the record, no join table. The database checks shape and size; the app checks each value against its field, so renaming a field never touches values |
