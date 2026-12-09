# Environment variables

| Name | Where | Needed from | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | browser + server | Phase 1 | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | browser + server | Phase 1 | Supabase publishable key; RLS protects all data |
| `NEXT_PUBLIC_SITE_URL` | browser + server | Phase 1 | Base URL used in invitation and sign-in links. Optional on Vercel: defaults to the production domain, or the preview URL on previews |
| `SUPABASE_SERVICE_ROLE_KEY` | server only (mark Sensitive in Vercel) | Phase 1 | Supabase secret key (`sb_secret_…`). Bypasses RLS; used only to create accounts from valid invitations, and later by webhooks and jobs |
| `ANTHROPIC_API_KEY` | server only (mark Sensitive in Vercel) | AI step 1 | Claude API key for the AI site builder, "Rewrite with AI", SEO suggestions and photo descriptions. Without it the AI buttons are hidden |
| `AI_MONTHLY_BUDGET_USD` | server | optional | What one business may spend on AI per calendar month (default `5`). Platform admins are not limited |
| `AI_SITE_BUILDER_FOR_OWNERS` | server | optional | `true` shows "Build my site with AI" to business owners; otherwise only platform admins see it (default `false`) |
| `NEXORA_DEMO_DATA` | server | optional | `off` hides the demo workspace outside production |

Values are validated at startup in `src/env.ts`. Set them in Vercel under Project Settings > Environment Variables, separately for Production and Preview.

## Website contact form (Phase 3)

| Name | Where | Purpose |
| --- | --- | --- |
| `RESEND_API_KEY` | server only (Sensitive) | Sends the "new website message" email to business owners. Without it, messages are still saved to the CRM, but no email goes out |
| `EMAIL_FROM` | server | Sender, like `Nexora <notifications@yourdomain.com>`. The domain must be verified in Resend |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | browser + server | Cloudflare Turnstile site key (public by design) |
| `TURNSTILE_SECRET_KEY` | server only (Sensitive) | Turnstile secret, checked on the server |
| `TURNSTILE_HOSTNAMES` | server | Comma-separated client domains added to the Turnstile widget (free plan: 10 per widget). The app's own domain is always included. Forms on other domains skip Turnstile and rely on the hidden honeypot field and rate limits (5 per visitor per 10 minutes, 200 per site per hour) |
| `IP_HASH_SALT` | server only (Sensitive, optional) | Random string (16+ characters) used to fingerprint visitor IPs for form rate limits. Falls back to the service-role key, so rotating that key would otherwise reset rate limits |

## Marketing (M0 onward)

| Name | Where | Purpose |
| --- | --- | --- |
| `INTEGRATIONS_ENCRYPTION_KEY` | server only (Sensitive) | Not needed until accounts like Facebook or Google Ads can be connected (M6 and later). 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts their sign-in tokens with AES-256-GCM before they are stored. Never change it once tokens are stored: they would have to be connected again |

Campaign tracking needs no settings. Public sites remember a visitor's campaign tags, ad click ids and referring site in `sessionStorage` (no cookies) and send them with forms and bookings; `marketing_record_touch()` saves them.
