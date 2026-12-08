-- Security hardening from the 2026-12-08 audit.
--  1. Audit entries written from the app: only business admins (or platform admins), and
--     only website/media event names. Before, any viewer could write any event name for
--     their own business, so the log could be padded with misleading entries.
--  2. Platform admin powers need a second sign-in step once the admin has set one up:
--     an admin with a verified authenticator app must be signed in at aal2 (password plus
--     code). A stolen password alone then gives no access to other businesses.

-- ---------------------------------------------------------------- 1. audit entries
create or replace function public.record_audit_event(p_tenant uuid, p_action text, p_target_type text default null,
  p_target_id text default null, p_metadata jsonb default '{}'::jsonb, p_impersonation uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_action !~ '^(site|page|media)\.[a-z_]+$' then
    raise exception 'invalid action name' using errcode = '22023';
  end if;
  if not (app.is_platform_admin() or (p_tenant is not null and app.has_tenant_role(p_tenant, 'admin'))) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_impersonation is not null and not exists (
    select 1 from public.admin_impersonations i
    where i.id = p_impersonation and i.admin_id = auth.uid()) then
    raise exception 'invalid impersonation' using errcode = '42501';
  end if;
  perform app.audit(p_action, p_tenant, p_target_type, p_target_id, p_metadata, p_impersonation);
end $$;

-- ---------------------------------------------------------------- 2. admin second step
-- Same pattern as Supabase's MFA guide: users with a verified factor must be at aal2.
create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.is_platform_admin from public.profiles p where p.id = auth.uid()),
    false)
  and (
    coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
  )
$$;
