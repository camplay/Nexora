# Nexora roadmap: Command Center 1.0 and platform improvements

Checklist key: `[x]` done and tested · `[~]` partly done · `[!]` blocked · `[ ]` not started.
"Untested" is written out where something was built but not exercised against a real service.

Background: [audit](docs/AUDIT.md) · [architecture](docs/ARCHITECTURE.md) ·
[performance](docs/PERFORMANCE.md) · [AI Command Center](docs/AI_COMMAND_CENTER.md)

## Already shipped (PRs 1 to 24)

- [x] Foundation: auth, tenants, roles, invites, RLS, admin console, impersonation, admin MFA
- [x] Website engine, live editor, templates, media, automatic domains (real custom domain untested)
- [x] CRM: contacts, leads pipeline, notes, tasks; website form to lead
- [x] Booking: services, hours, widget, customer manage link
- [~] Texting: built, runs in test mode (untested with a real Twilio number)
- [x] Automations with pg_cron runner, Ask AI step
- [x] Analytics (visits, trends), demo business, AI gateway + credits, actions + approvals, assistant, insights (live AI untested: no API key yet)
- [!] Billing (Stripe), Twilio number, Resend email: wait on the LLC

## Milestone 1: performance, live dashboard, design consistency, navigation, loading and error states

Goal: every real business gets a useful home screen from its own data, screens feel instant, and shared UI looks the same everywhere.

- [x] Live Overview for real businesses (today, needs attention, last 30 days, pipeline, recent activity, get set up), each part streamed separately
- [x] Remove the static sample dashboard and the Recharts dependency
- [x] Instant loading skeletons for every dashboard and admin screen (`loading.tsx`)
- [x] "Not found" inside the app shell for missing records
- [x] ⌘K finds customers by name, phone or email and offers quick "new" actions
- [x] Shared `SegmentedLinks` (period pickers) and `SectionTabs` (sub-navigation) used everywhere
- [x] Tenant lookup: one query instead of two, run alongside the profile read
- [x] Public websites no longer load zod; website screens load supabase-js only when uploading
- [x] Performance budgets written down and measured before/after

Status: **complete, waiting for review** (see the pull request). Live check on production after merge is untested: the build machine cannot sign in to the app.

Acceptance: typecheck, lint, unit, SQL and build pass; no route's JS grows; Overview shows only real numbers; tenant isolation suite passes; a viewer sees no AI queue.

## Milestone 2: unified customer experience, connected workflows, notifications, onboarding

- [x] Contact page timeline merges notes, form messages, texts, appointments, tasks and AI actions (one service, paginated)
- [x] Contacts list: server-side pagination and filters (source, tag); "has open lead" left for later
- [x] Cross-links: "Text" on contacts and appointments opens the in-app conversation; timeline texts link to their conversation; conversations already link to the contact
- [x] In-app notifications (new lead, new text, booking, approval waiting, automation failing): one `notifications` table, per-user read state, bell in the top bar, per-person preferences
- [x] Sidebar counts (unread texts, approvals) refreshed on navigation
- [ ] Self-serve onboarding part 1 (signup + set-up wizard), only after Cameron approves the onboarding plan (on hold)

## Milestone 3: AI Command Center interface and engine

- [x] Command Center home merges Overview and AI home (Ask Nexora, waiting suggestions and approvals, plan my day, latest insight, recent AI activity)
- [x] Ask Nexora launcher on every screen (top bar and ⌘K), aware of the customer, conversation or appointment on screen
- [x] Read-tool registry (typed, RLS-scoped service calls; no free-form SQL): find customers, customer details, leads, appointments, conversations, overdue tasks, metrics (admins)
- [x] New write actions through the existing `ai_actions` registry (book appointment, draft automation): built in Milestone 4, approval only
- [x] Approval cards inline where the record lives (contact page, conversation)

## Milestone 4: proactive AI, background execution, business intelligence, usage enforcement

- [x] Rules-based signals (uncontacted lead, unread text, missed appointment, failing automation, leads down), de-duplicated and capped ("Needs a look" on the Command Center home; "Not today" hides one for the day)
- [x] Morning briefing (background, credits-funded, off until an owner turns it on)
- [x] Credit estimate shown before paid AI requests (Ask Nexora, writing tools, site builder, reply drafts); clear out-of-credit states in Ask Nexora
- [x] New AI actions: book an appointment (always needs approval), draft an automation (admin approval, saved switched off)
- [ ] Live test with real AI (waits on `ANTHROPIC_API_KEY`)

## Milestone 5: industry templates, integrations, subscription readiness, hardening

- [x] Industry starter setups (Settings > Customize): services, automations (added switched off), suggested fields and notes for AI per trade; adds only what's missing
- [x] Notes for AI: the owner's own instructions, read with the business facts in every AI request
- [x] Custom fields on contacts and leads (admins define, staff fill in; shown to AI as data)
- [x] Rate-limit and webhook review: cron secrets compared in constant time, Ask Nexora no longer returns internal error text, website page-view rows capped per site and day
- [ ] Industry terminology (e.g. "client" vs "customer") and per-trade pipeline stages: not done; every current industry is a home service and the default stages fit
- [ ] Google Business Profile / Search Console (needs a Google Cloud app)
- [ ] Stripe plans and credit packs (needs the LLC)
- [ ] Load test and Supabase Pro items (leaked-password protection)
