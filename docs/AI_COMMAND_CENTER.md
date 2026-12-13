# AI Command Center

Plan for Command Center 1.0 (Milestones 3 and 4 in [../ROADMAP.md](../ROADMAP.md)). It builds on
the AI platform that already exists; nothing here replaces it.

## What already exists (audited 2026-12-09)

| Piece | Where | State |
| --- | --- | --- |
| Gateway: every AI call reserves the business's credits first, settles after | `src/server/ai/gateway.ts`, `wallet.ts`, SQL `ai_reserve` / `ai_settle` | Done |
| Feature switches, per-feature daily limits, platform kill switch | `ai_features`, `ai_settings`, `app.ai_blocked_reason()` | Done |
| Action registry (13 types, 8 available) with risk, max mode, approver role, daily limit | table `ai_action_types` | Done |
| Per-business mode per action: off / advisory / approval / autonomous, plus a ceiling | `ai_action_policies`, AI > Settings | Done |
| Action lifecycle: proposed, approved, rejected, expired, executing, succeeded, failed, cancelled; expiry; idempotency key; attribution (proposed_by, approved_by, executed_by) | `ai_actions`, `src/server/ai/actions/execute.ts` | Done |
| Assistant (questions over business records, proposes actions, links only to records it was shown) | AI > Ask, `src/server/services/ai-assistant.ts`, `server/ai/context/records.ts` | Done, but only reachable from the AI tab |
| Insights, written reports, plan my day, weekly background insights | `ai-insights.ts`, `jobs/ai-weekly-insights.ts` | Done |
| AI step in automations | `jobs/automation-ai-step.ts` | Done |
| Prompt-injection guard: customer text wrapped as untrusted | `server/ai/context/untrusted.ts` | Done |

Live AI calls have not run in production yet (no `ANTHROPIC_API_KEY`), and Stripe credit
purchases wait on the LLC. Credits can be granted by hand from /admin.

## Gaps to close

1. **No single place.** Overview, AI home, Ask and Insights are separate. Command Center joins them: the Overview becomes the Command Center home (Milestone 1 builds its live data half), and Ask Nexora is reachable from every screen.
2. **Ask Nexora is not global.** Add a launcher in the top bar and ⌘K ("Ask Nexora: ...") that opens a side panel bound to the current page's record (contact, lead, conversation) as context.
3. **Read tools are prompt-stuffed, not tools.** The assistant gets a fixed snapshot. Command Center 1.0 adds a small read-tool registry (search customers, list leads by filter, appointments in a range, unanswered conversations, overdue tasks, metrics for a period) that the model calls through the gateway. Each tool is a typed service call run as the asking user, so RLS applies; there is no free-form SQL.
4. **Write tools reuse the action registry.** No new path: the model can only propose rows in `ai_actions`; `execute.ts` runs them under the business's mode for that type. New types (create appointment, create automation draft, draft campaign) are added to `ai_action_types` with `available = false` until built and tested.
5. **Proactive signals.** A rules pass (no AI cost) finds: new lead not contacted in N hours, unread text older than N hours, missed appointment with no follow-up, automation failing repeatedly, metric moved more than a threshold. Signals are de-duplicated per record and day, ranked, and capped per business per day. AI only writes the wording when the business has background AI on.
6. **Usage enforcement in the UI.** Show remaining credits and what a request will cost before it runs (estimate exists in `server/ai/estimate.ts`).

## Built in Milestone 3 (2026-12-13)

- **Command Center home** (`/app/<slug>`): the AI card in `app/app/[tenant]/command-center.tsx` shows Ask Nexora, what is waiting for this person (approvals they may give first, then suggestions), plan my day, the latest insight (admins) and recent AI activity. Viewers see only Ask Nexora.
- **Ask Nexora** (`components/shell/ask-nexora.tsx`, `POST /api/ai/ask`): a side panel from the top bar or ⌘K ("Ask Nexora: …"). It sends the record on screen (`lib/ask-focus.ts`: contact, conversation or appointment), which the server reads again as the person and adds as "On screen now". Answers are saved as ordinary AI chats.
- **Read tools** (`server/ai/tools/`): `find_customers`, `customer_details`, `leads`, `appointments`, `conversations` (staff+), `overdue_tasks`, `metrics` (admins; also enforced in SQL). The first pass may ask for up to 3; each tool validates its own arguments with a strict schema, runs a capped query with the person's client, and adds `[kind:id]` references so answers can link only to returned records. A lookup that fails or isn't allowed becomes a note, never an error.
- **Inline approvals**: waiting actions about a customer show on their page and in their conversation (`InlineActions` in `app/app/[tenant]/ai/shared.tsx`).
- Not yet: new write action types (book appointment, draft automation) move to Milestone 4, since they need SQL rows and a live AI test.

## Built in Milestone 4 (2026-12-13)

- **Needs a look** (`lib/signals.ts` rules, `server/services/signals.ts` reads, `app/app/[tenant]/_signals/`): new lead not reached after 2 hours, text unread for 2 hours, missed or unmarked appointment with no follow-up, automation failing twice in a week, new leads down by half week over week. No AI and no cost. One signal per record (keyed by kind and record), ranked, at most 5 shown with a count of the rest. "Not today" stores a per-person row in `signal_dismissals` until the business's date changes.
- **Morning briefing** (`server/jobs/ai-morning-briefing.ts`, prompt `server/ai/prompts/briefing.ts`): the nightly AI job writes one per business per local day from today's appointments (first names, services, times) and the top signals, for businesses that switch it on. About 1 credit. Saved in `ai_reports` (kind `briefing`, trigger `daily`) and shown to owners and admins at the top of the AI card. Links are limited to paths the job offered.
- **New actions**: `appointment.book` (approval at most; the handler re-checks the customer, service, time window and calendar overlap, and assigns the approver) and `automation.draft` (admin approval; created switched off). The assistant offers automation drafts to owners and admins only.
- **Costs up front**: Ask Nexora shows the cost per question and credits left, and says why when AI is off or out of credits. AI buttons in the website tools and reply drafts show their typical cost (`creditHint`).
- Differences from the plan: signals are capped per screen (5) rather than per business per day, and their wording comes from the rules, not AI.

## Permission model (unchanged, restated)

- The server decides. The UI hides buttons, but `ai_actions` rows are created and executed only by SQL functions that check role, mode, daily limit, expiry and business status.
- Modes: **Advisory** (suggest only), **Approval** (prepare and wait), **Autonomous** (run within the daily limit). High-risk types cap at Approval unless the type allows more; `site.publish` is always advisory.
- Revocation: turning a type off, lowering the ceiling, or turning AI off for the business cancels pending proposals of that type at execution time (execute re-checks the current policy).
- Attribution: every row records the asking user or `system` with the trigger (automation, weekly job) that caused it.

## Acceptance criteria for Command Center 1.0

- A staff member can ask a question from any screen and get an answer that links only to real records they can see.
- Asking for a change produces an action card that follows the business's mode for that action type; approval and autonomous runs are logged with the person or process responsible.
- A viewer can never see the action queue or trigger an action (RLS test).
- Proactive cards never repeat for the same record on the same day, and never exceed the daily cap.
- With AI off, out of credits, or the platform kill switch on, every AI entry point says why and nothing is charged.

## Tests to add

- SQL: read-tool functions respect RLS across tenants; signal de-duplication; cap per day.
- Vitest: tool argument schemas reject unknown fields; tool output never includes token hashes, booking secrets or provider costs; prompt builder wraps customer text.
- Race: two approvals of the same action run it once (exists for wallet; extend to actions).
