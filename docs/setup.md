# Setup

## Local development

1. `pnpm install`
2. Copy `.env.example` to `.env.local` and fill in the Supabase URL and publishable key.
3. `pnpm dev`, then open http://localhost:3000/sign-in.

Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm test:db` (needs `DATABASE_URL` pointing at any Postgres 15+ server you can create databases on).

## Database

Migrations live in `supabase/migrations` and are applied in filename order. Apply them with the Supabase CLI (`supabase db push`), the Supabase GitHub integration, or by pasting each file into the Supabase SQL editor.

## First platform admin

Accounts are invite-only, so the first admin is created by hand once:

1. Supabase dashboard > Authentication > Users > Add user > Create new user (your email, a password, auto-confirm on).
2. In the SQL editor run: `update public.profiles set is_platform_admin = true where email = 'you@example.com';`
3. Sign in at `/sign-in`. You land on `/admin`.

## Supabase Auth settings

- Authentication > URL Configuration: set Site URL to the production URL and add `https://*.vercel.app/**` and `http://localhost:3000/**` to Redirect URLs, so sign-in links work on previews.
- Authentication > Sign In / Providers > Email: keep "Allow new users to sign up" on (invite links rely on it; the app only creates users from an invitation page).
- Supabase's built-in email sender is rate limited and meant for testing. Resend is connected as the SMTP sender before real clients are invited.
