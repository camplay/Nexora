# Multi-tenant security

Every business is a **tenant**. Isolation is enforced twice, so a bug in one layer is caught by the other.

## Database (Row Level Security)

- Every table in `public` has RLS **enabled and forced**. `scripts/test-db.sh` fails CI if a table does not.
- Every business-owned table has a `tenant_id`; CI fails if a new table lacks one (platform tables are allow-listed in the test).
- Supabase grants `ALL` on new tables to `anon` and `authenticated` by default. Each migration revokes that and grants back only what is needed, often per column (for example, `profiles.is_platform_admin` cannot be updated by any signed-in user).
- Policies call helpers in the private `app` schema:
  - `app.is_platform_admin()` reads `profiles.is_platform_admin` for `auth.uid()`.
  - `app.has_tenant_role(tenant, min_role)` checks `tenant_members`. Roles rank owner > admin > staff > viewer.
  - `app.can_write(tenant, min_role)` also requires the tenant to be `active`, so suspended accounts are read-only.
- Privileged changes go through `SECURITY DEFINER` functions that check the caller and write `audit_log`: `admin_create_tenant`, `admin_set_tenant_status`, `create_invitation`, `revoke_invitation`, `accept_invitation`, `set_member_role`, `remove_member`, `start_impersonation`, `end_impersonation`, `record_audit_event`. None are callable by `anon`.
- A business must always keep at least one owner.
- `notifications` are personal: each person reads and marks read only their own rows (only `read_at` is updatable) and nobody can insert them. They are written by `app.notify` (security definer, triggers only), which sends only to current members at or above the kind's minimum role, skips suspended businesses, and only accepts links inside `/app/<slug>`. Approval notices go only to people allowed to approve that action. `notification_prefs` rows are per person and only their owner can read or change them.

## Server

- `src/server/auth/tenant.ts` resolves the tenant from the URL slug, then checks the signed-in user's membership. Unknown or forbidden tenants return 404, so other businesses' existence isn't revealed.
- Server Actions take the tenant from that server-side context. Any tenant id in a form body is ignored.
- All input is validated with Zod (`src/lib/validation.ts`).
- Queries use `createUserClient()`, which acts as the user, so RLS applies. The service-role client (`src/server/db/admin.ts`) bypasses RLS; ESLint blocks importing it outside `src/server/jobs`, `src/server/integrations`, `src/app/api/webhooks` and `src/server/auth/invite-signup.ts`.
- Database error text is never shown to users (`friendlyDbError`).

## Platform admin and impersonation

- `is_platform_admin` can only be set from the database (SQL editor or a migration).
- To open a business's dashboard, an admin must give a reason. That creates an `admin_impersonations` row (1 hour), an `impersonation.started` audit entry, and a banner on every page. Admin access starts and ends are audited, and the admin is shown as "Nexora admin" in the dashboard.

## Invitations

- The server generates a 32-byte random token; only its SHA-256 hash is stored. Links expire after 7 days, work once, and only for the invited email address.
- New accounts can only be created from an invitation page. The sign-in page never creates users (`shouldCreateUser: false` is fixed on the server).
- After sign-in, the `next` path goes through `safeRedirectPath()` (`src/lib/safe-redirect.ts`), so links can't bounce people to another site.
- Two-step sign-in: any user can add an authenticator app at `/mfa`. Once a platform admin has one, `app.is_platform_admin()` is false unless the session is at `aal2`, and the app sends them to `/mfa` for a code.
- Website contact form: requests without an `Origin` header are refused. When Turnstile is configured, only a site's own custom domains that aren't on the Turnstile list skip it.
- Security headers are set in `next.config.ts`; signed-in screens can't be framed.
- On the invitation page a new person chooses a password. The server checks the token with the service-role client (`src/server/auth/invite-signup.ts`, the only non-integration file allowed to use it), creates a confirmed account for the email stored on the invitation (never an email from the browser), signs them in, then joins them through `accept_invitation()` as that user. No email link is involved, so it works across browsers and isn't affected by email rate limits.

## Tests

`supabase/tests/tenant_isolation.sql` creates two businesses and checks, among other things, that owner B cannot read, change, invite into, re-role, suspend, impersonate or audit business A, that staff cannot manage the team, that a suspended business is read-only, and that anonymous visitors can read nothing. It runs in a transaction and rolls back, so it is safe against any database.

## Review, 2026-12-15 (Command Center milestone 5)

- Webhooks: Twilio inbound and status callbacks verify `X-Twilio-Signature` in constant time before reading anything.
- Jobs: every `/api/jobs/*` route needs `Bearer <CRON_SECRET>` (or, for automations, the database's own job secret). The comparison is now constant time (`src/server/jobs/cron-auth.ts`).
- Public endpoints: the website form and online booking keep their per-sender limits in SQL; booking slots are read-only and capped at 14 days. The page-view beacon now stops adding new rows past 2,000 per site and day, so made-up paths can't fill the table.
- Ask Nexora returns only messages written for people (AI errors); anything unexpected is logged, not shown.
- Custom fields: admins define them (RLS); values are written only through the record's own update policy (staff and up) and checked for shape and size in SQL. AI sees them wrapped as data.
- Still open: no load test yet; leaked-password protection needs Supabase Pro.
