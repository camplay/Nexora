# Performance

Budgets, how they are measured, and results. Measure before and after every change that could
move a number; don't optimise blind.

## How to measure

- **JavaScript per screen:** `pnpm build` (any placeholder public env works), then
  `node scripts/js-budget.mjs .`. It sums the gzipped size of every script each prerendered
  route shell loads (framework included), so numbers compare across builds.
- **Web vitals (LCP, INP, CLS):** Vercel Speed Insights on production, 75th percentile. Not
  enabled yet; until then use Lighthouse mobile on the
  live site and Chrome DevTools on the dashboard.
- **Server and database time:** Vercel runtime logs per route; Supabase query performance
  report (Dashboard > Reports > Query performance).

## Budgets

| Metric | Budget | Applies to |
| --- | --- | --- |
| JS per client website page | 200 KB gz | `/sites/*` (customers' customers on phones) |
| JS per dashboard screen | 300 KB gz, never grow without a reason in the PR | `/app/[tenant]/*` |
| JS for the website editor | 330 KB gz | editor screens |
| LCP | 2.5 s (p75, mobile) | client websites and Overview |
| INP | 200 ms (p75) | everywhere |
| CLS | 0.1 | everywhere (skeletons match final layout) |
| Sequential database round trips before a dashboard page's own queries | 2 | tenant screens |
| API routes (form, booking slots, site view) | 300 ms p75 server time | `/api/*` |

## Milestone 1 results (2026-12-09)

Measured with `scripts/js-budget.mjs` on main (905d458) and on this branch, same machine.

| Route | Before (KB gz) | After (KB gz) | Change |
| --- | ---: | ---: | ---: |
| `/app/[tenant]/websites/[siteId]/pages/[pageId]` | 379 | 316 | -63 |
| `/app/[tenant]` | 370 | 286 | -84 |
| `/app/[tenant]/websites` | 367 | 304 | -63 |
| `/app/[tenant]/seo` | 365 | 302 | -63 |
| `/app/[tenant]/websites/[siteId]` | 365 | 302 | -63 |
| `/app/[tenant]/websites/media` | 319 | 256 | -63 |
| `/app/[tenant]/contacts/[contactId]` | 292 | 293 | +1 |
| `/app/[tenant]/appointments/[appointmentId]` | 291 | 292 | +1 |
| `/app/[tenant]/appointments/availability` | 291 | 292 | +1 |
| `/app/[tenant]/appointments/new` | 291 | 292 | +1 |
| `/app/[tenant]/appointments/services` | 291 | 292 | +1 |
| `/app/[tenant]/leads` | 291 | 292 | +1 |
| `/app/[tenant]/ai` | 290 | 291 | +1 |
| `/app/[tenant]/ai/settings` | 290 | 291 | +1 |
| `/app/[tenant]/ai/activity` | 288 | 289 | +1 |
| `/app/[tenant]/ai/approvals` | 288 | 289 | +1 |
| `/app/[tenant]/ai/assistant` | 288 | 289 | +1 |
| `/app/[tenant]/ai/insights` | 288 | 289 | +1 |
| `/app/[tenant]/ai/insights/[reportId]` | 288 | 289 | +1 |
| `/app/[tenant]/ai/usage` | 288 | 289 | +1 |
| `/app/[tenant]/automations` | 288 | 289 | +1 |
| `/app/[tenant]/automations/[automationId]` | 288 | 289 | +1 |
| `/app/[tenant]/automations/new` | 288 | 289 | +1 |
| `/app/[tenant]/contacts/new` | 288 | 289 | +1 |
| `/app/[tenant]/leads/stages` | 288 | 289 | +1 |
| `/app/[tenant]/analytics` | 285 | 286 | +1 |
| `/admin/tenants/new` | 257 | 258 | +1 |
| `/admin/tenants/[id]` | 255 | 256 | +1 |
| `/app/[tenant]/conversations` | 255 | 256 | +1 |
| `/app/[tenant]/conversations/settings` | 255 | 256 | +1 |
| `/app/[tenant]/settings` | 254 | 255 | +1 |
| `/admin` | 253 | 254 | +1 |
| `/admin/demo` | 253 | 254 | +1 |
| `/admin/ai` | 251 | 252 | +1 |
| `/admin/audit` | 251 | 252 | +1 |
| `/admin/tenants` | 251 | 252 | +1 |
| `/app/[tenant]/appointments` | 251 | 252 | +1 |
| `/app/[tenant]/contacts` | 251 | 252 | +1 |
| `/design-system` | 241 | 240 | -1 |
| `/editor-frame/[siteId]/[pageId]` | 239 | 239 | +0 |
| `/sites/[key]/appointment/[token]` | 228 | 194 | -34 |
| `/preview/[siteId]/[[...path]]` | 226 | 193 | -33 |
| `/sites/[key]/[[...path]]` | 226 | 193 | -33 |
| `/invite/[token]` | 201 | 201 | +0 |
| `/mfa` | 200 | 200 | +0 |
| `/sign-in` | 200 | 200 | +0 |
| `/index` | 188 | 188 | +0 |
| `/_not-found` | 187 | 187 | +0 |
| `/no-access` | 187 | 187 | +0 |
| `/_global-error` | 173 | 173 | +0 |

What changed:

- **Overview −84 KB:** the static sample dashboard and Recharts (111 KB gz, used nowhere else) are gone. The live Overview is server-rendered; its only client code is the small visits chart already used by Analytics.
- **Website screens −63 KB:** supabase-js now loads only when someone uploads an image.
- **Client websites −33 KB (now 193 KB, inside budget):** the contact form no longer pulls in zod.
- **+1 KB on other screens:** the ⌘K customer search (a Server Action reference and debounce).
- **Database round trips:** a dashboard request used to run Auth check, profile, tenant, membership in a row (4). The tenant and membership are now one query, run alongside the profile read (2).
- **Perceived speed:** every dashboard and admin screen now shows a skeleton inside the shell the instant a link is clicked (`loading.tsx`); before, the click looked dead until the next page's data arrived. The Overview streams each part separately.

Not measured here: real LCP/INP (needs production traffic or Speed Insights), and server timings (no production database access from the build machine). Check Vercel logs after deploy.

## Milestone 2 (notifications, timeline, contacts pages)

Measured the same way after Milestone 2.

- **Dashboard screens +1 to +2 KB:** the notification bell and the shared status provider (counts for the bell and sidebar). They refresh on navigation and when the tab comes back into view; there is no polling.
- **Contact page 293 → 295 KB:** the merged timeline is server-rendered; the extra is the bell.
- **Overview 286 → 287 KB, client websites unchanged at 193 KB.**
- **Database:** the top bar counts are one Server Action with three count queries (`head: true`, so no rows come back). The contact timeline reads activities and texts in parallel, at most 30 of each per page, and reuses the follow-ups the page already loads. The contacts list now reads 50 rows per page instead of up to 200.
- Website editor screens stay at 304 to 318 KB, still over the 300 KB dashboard budget but inside the 330 KB editor budget.

## Milestone 3 (Command Center home, Ask Nexora)

- **Dashboard screens +2 to +4 KB:** the Ask Nexora panel (in the shell, so on every business screen). Its answers come from a route handler; nothing extra loads until it is opened.
- **Command Center home 287 → 292 KB:** the AI card (approve or dismiss forms, plan my day). The approve form and plan my day were split out of the large AI forms module so other screens don't carry it.
- **Conversations 257 → 261 KB, contact page 295 → 298 KB:** inline approval cards.
- **Database:** the home's AI card adds five parallel reads (balance, settings, open and recent actions, latest insight), in its own Suspense boundary so it never holds up today's schedule. Inline cards add two reads, only for staff and up.
- **AI cost:** a question that needs a lookup is two AI requests (each reserved and charged separately). Most questions are answered in one.

## Milestone 4 (proactive AI)

- **Command Center home 292 → 293 KB, contact page 298 → 299 KB, conversations unchanged at 261 KB.** The signals list is server-rendered; only the "Not today" button is client code.
- **Database:** "Needs a look" is six parallel capped reads plus one round of follow-up lookups for the customers involved, in its own Suspense boundary (it shows nothing until ready, so it never delays the page). The top bar status adds one balance read.
- **AI cost:** the morning briefing is one fast-model request a day (about 1 credit) for businesses that turn it on. Signals cost nothing.

## Milestone 5 (starter setups, custom fields)

- **Contact page 299 → 300 KB** (the custom field editor, its own small client module), right at the 300 KB dashboard budget. Settings 260 KB, the new Customize tab 260 KB, everything else unchanged.
- **Database:** the contact page adds one read for field definitions and, only when the business has fields, one for the values of the customer and their leads. The starter setup preview is four small reads.

## Known opportunities (next milestones)

- zod is still in most dashboard screens (31 KB gz) because client forms validate with the shared schemas. Worth it for forms; split constants out of `src/lib/*.ts` where a component only needs labels.
- Functions run in `pdx1`, Supabase in `us-west-1`. Moving functions to `sfo1` (vercel.json `regions`) would cut each database round trip by roughly 15 to 20 ms. Low risk; do it with a before/after log comparison.
- Leads board loads up to 1,000 leads; fine today, revisit past a few hundred open leads.
