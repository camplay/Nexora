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
