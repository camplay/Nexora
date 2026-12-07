-- Phase 1 foundation: tenants, members, profiles, business profiles, invitations,
-- audit log, admin impersonation. Every table has RLS forced on.
--
-- Security model (see docs/security.md):
--   * Tenant isolation is enforced here by RLS, and again in the server layer.
--   * Browsers never choose a tenant_id that is trusted; membership is checked from auth.uid().
--   * Privileged changes (create tenant, suspend, roles, invites, impersonation) go through
--     SECURITY DEFINER functions that check the caller and write to the audit log.
--   * Supabase grants ALL on new public tables to anon/authenticated by default, so every
--     table below revokes those and grants back only what is needed.

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------- types
create type public.tenant_status as enum ('active', 'suspended', 'cancelled');
create type public.member_role as enum ('owner', 'admin', 'staff', 'viewer');

-- ---------------------------------------------------------------- helpers
create function app.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create function app.role_rank(r public.member_role) returns int
language sql immutable as $$
  select case r when 'owner' then 4 when 'admin' then 3 when 'staff' then 2 else 1 end
$$;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------- tenants
create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$'),
  status public.tenant_status not null default 'active',
  status_reason text,
  industry text,
  timezone text not null default 'America/Boise',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger tenants_updated_at before update on public.tenants
  for each row execute function app.set_updated_at();

create table public.tenant_members (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index tenant_members_user_idx on public.tenant_members (user_id);

create table public.business_profiles (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  legal_name text,
  phone text,
  email text,
  website_url text,
  address_line1 text,
  address_line2 text,
  city text,
  region text,
  postal_code text,
  country text not null default 'US',
  service_area text[] not null default '{}',
  hours jsonb not null default '{}'::jsonb,
  social jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create trigger business_profiles_updated_at before update on public.business_profiles
  for each row execute function app.set_updated_at();

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  email text not null check (email = lower(email) and position('@' in email) > 1),
  role public.member_role not null,
  token_hash text not null unique,
  invited_by uuid references public.profiles (id) on delete set null,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index invitations_tenant_idx on public.invitations (tenant_id);

create table public.admin_impersonations (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 hour',
  ended_at timestamptz
);
create index admin_impersonations_admin_idx on public.admin_impersonations (admin_id, tenant_id);

create table public.audit_log (
  id bigint generated always as identity primary key,
  tenant_id uuid references public.tenants (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  impersonation_id uuid references public.admin_impersonations (id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now()
);
create index audit_log_tenant_idx on public.audit_log (tenant_id, created_at desc);
create index audit_log_created_idx on public.audit_log (created_at desc);

-- ---------------------------------------------------------------- access helpers
-- SECURITY DEFINER so policies can read membership without recursive RLS.
create function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.is_platform_admin from public.profiles p where p.id = auth.uid()),
    false)
$$;

-- Caller is a member of the tenant with at least min_role.
create function app.has_tenant_role(tid uuid, min_role public.member_role default 'viewer')
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = tid
      and m.user_id = auth.uid()
      and app.role_rank(m.role) >= app.role_rank(min_role))
$$;

-- Caller may change the tenant's data: platform admin, or a member with min_role
-- on a tenant that is active (suspended / cancelled tenants are read-only).
create function app.can_write(tid uuid, min_role public.member_role default 'staff')
returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_platform_admin()
      or (app.has_tenant_role(tid, min_role)
          and exists (select 1 from public.tenants t where t.id = tid and t.status = 'active'))
$$;

create function app.can_read(tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_platform_admin() or app.has_tenant_role(tid, 'viewer')
$$;

-- Internal audit writer used by the functions below.
create function app.audit(
  p_action text, p_tenant uuid, p_target_type text default null, p_target_id text default null,
  p_metadata jsonb default '{}'::jsonb, p_impersonation uuid default null)
returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (tenant_id, actor_id, impersonation_id, action, target_type, target_id, metadata)
  values (p_tenant, auth.uid(), p_impersonation, p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb))
$$;

grant execute on function app.is_platform_admin(), app.has_tenant_role(uuid, public.member_role),
  app.can_write(uuid, public.member_role), app.can_read(uuid), app.role_rank(public.member_role)
  to authenticated, service_role;
revoke all on function app.audit(text, uuid, text, text, jsonb, uuid) from public;

-- ---------------------------------------------------------------- new user -> profile
create function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, lower(coalesce(new.email, '')), nullif(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- ---------------------------------------------------------------- RLS + grants
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.tenants enable row level security;
alter table public.tenants force row level security;
alter table public.tenant_members enable row level security;
alter table public.tenant_members force row level security;
alter table public.business_profiles enable row level security;
alter table public.business_profiles force row level security;
alter table public.invitations enable row level security;
alter table public.invitations force row level security;
alter table public.admin_impersonations enable row level security;
alter table public.admin_impersonations force row level security;
alter table public.audit_log enable row level security;
alter table public.audit_log force row level security;

revoke all on public.profiles, public.tenants, public.tenant_members, public.business_profiles,
  public.invitations, public.admin_impersonations, public.audit_log from anon, authenticated;

-- profiles: see yourself, people you share a tenant with, or everyone if platform admin.
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or app.is_platform_admin()
  or exists (
    select 1 from public.tenant_members mine
    join public.tenant_members theirs on theirs.tenant_id = mine.tenant_id
    where mine.user_id = auth.uid() and theirs.user_id = profiles.id));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- tenants: members read their own; owners/admins may rename; status only via functions.
grant select on public.tenants to authenticated;
grant update (name, industry, timezone) on public.tenants to authenticated;
create policy tenants_select on public.tenants for select to authenticated
  using (app.can_read(id));
create policy tenants_update on public.tenants for update to authenticated
  using (app.can_write(id, 'admin')) with check (app.can_write(id, 'admin'));

-- tenant_members: members see their tenant's roster; changes only via functions.
grant select on public.tenant_members to authenticated;
create policy tenant_members_select on public.tenant_members for select to authenticated
  using (app.can_read(tenant_id));

-- business_profiles
grant select on public.business_profiles to authenticated;
grant update (legal_name, phone, email, website_url, address_line1, address_line2, city, region,
  postal_code, country, service_area, hours, social) on public.business_profiles to authenticated;
create policy business_profiles_select on public.business_profiles for select to authenticated
  using (app.can_read(tenant_id));
create policy business_profiles_update on public.business_profiles for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));

-- invitations: tenant owners/admins and platform admins can see them; created via function.
grant select on public.invitations to authenticated;
create policy invitations_select on public.invitations for select to authenticated
  using (app.is_platform_admin() or app.has_tenant_role(tenant_id, 'admin'));

-- admin_impersonations: platform admins only.
grant select on public.admin_impersonations to authenticated;
create policy admin_impersonations_select on public.admin_impersonations for select to authenticated
  using (app.is_platform_admin());

-- audit_log: platform admins see all; tenant owners/admins see their tenant's entries.
grant select on public.audit_log to authenticated;
create policy audit_log_select on public.audit_log for select to authenticated
  using (app.is_platform_admin() or (tenant_id is not null and app.has_tenant_role(tenant_id, 'admin')));

-- ---------------------------------------------------------------- privileged functions
-- All are SECURITY DEFINER with an explicit caller check and an audit entry.

create function public.admin_create_tenant(p_name text, p_slug text, p_industry text default null,
  p_timezone text default 'America/Boise')
returns public.tenants
language plpgsql security definer set search_path = '' as $$
declare t public.tenants;
begin
  if not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  insert into public.tenants (name, slug, industry, timezone, created_by)
  values (trim(p_name), lower(trim(p_slug)), nullif(trim(p_industry), ''), coalesce(p_timezone, 'America/Boise'), auth.uid())
  returning * into t;
  insert into public.business_profiles (tenant_id, legal_name) values (t.id, t.name);
  perform app.audit('tenant.created', t.id, 'tenant', t.id::text,
    jsonb_build_object('name', t.name, 'slug', t.slug));
  return t;
end $$;

create function public.admin_set_tenant_status(p_tenant uuid, p_status public.tenant_status, p_reason text default null)
returns public.tenants
language plpgsql security definer set search_path = '' as $$
declare t public.tenants; old_status public.tenant_status;
begin
  if not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select status into old_status from public.tenants where id = p_tenant for update;
  if not found then raise exception 'tenant not found' using errcode = 'P0002'; end if;
  update public.tenants set status = p_status, status_reason = nullif(trim(p_reason), '')
    where id = p_tenant returning * into t;
  perform app.audit('tenant.status_changed', t.id, 'tenant', t.id::text,
    jsonb_build_object('from', old_status, 'to', p_status, 'reason', p_reason));
  return t;
end $$;

-- Creates an invitation; the caller supplies the SHA-256 hash of a random token that the
-- server generated, so the plain token never touches the database.
create function public.create_invitation(p_tenant uuid, p_email text, p_role public.member_role, p_token_hash text)
returns public.invitations
language plpgsql security definer set search_path = '' as $$
declare inv public.invitations;
begin
  if p_role = 'owner' then
    if not (app.is_platform_admin() or app.can_write(p_tenant, 'owner')) then
      raise exception 'not authorized' using errcode = '42501';
    end if;
  elsif not app.can_write(p_tenant, 'admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid token hash' using errcode = '22023';
  end if;
  update public.invitations set revoked_at = now()
    where tenant_id = p_tenant and email = lower(trim(p_email)) and accepted_at is null and revoked_at is null;
  insert into public.invitations (tenant_id, email, role, token_hash, invited_by)
  values (p_tenant, lower(trim(p_email)), p_role, p_token_hash, auth.uid())
  returning * into inv;
  perform app.audit('invitation.created', p_tenant, 'invitation', inv.id::text,
    jsonb_build_object('email', inv.email, 'role', inv.role));
  return inv;
end $$;

create function public.revoke_invitation(p_invitation uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare inv public.invitations;
begin
  select * into inv from public.invitations where id = p_invitation;
  if not found or not app.can_write(inv.tenant_id, 'admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.invitations set revoked_at = now() where id = p_invitation and accepted_at is null;
  perform app.audit('invitation.revoked', inv.tenant_id, 'invitation', inv.id::text, '{}'::jsonb);
end $$;

-- The signed-in user accepts an invitation addressed to their email.
create function public.accept_invitation(p_token_hash text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invitations; caller_email text;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select lower(email) into caller_email from public.profiles where id = auth.uid();
  select * into inv from public.invitations where token_hash = p_token_hash for update;
  if not found or inv.revoked_at is not null or inv.accepted_at is not null or inv.expires_at < now() then
    raise exception 'invitation is invalid or expired' using errcode = 'P0002';
  end if;
  if inv.email <> caller_email then
    raise exception 'invitation was sent to a different email address' using errcode = '42501';
  end if;
  insert into public.tenant_members (tenant_id, user_id, role)
  values (inv.tenant_id, auth.uid(), inv.role)
  on conflict (tenant_id, user_id) do update set role = excluded.role
    where app.role_rank(excluded.role) > app.role_rank(public.tenant_members.role);
  update public.invitations set accepted_at = now(), accepted_by = auth.uid() where id = inv.id;
  perform app.audit('invitation.accepted', inv.tenant_id, 'invitation', inv.id::text,
    jsonb_build_object('role', inv.role));
  return inv.tenant_id;
end $$;

create function public.set_member_role(p_tenant uuid, p_user uuid, p_role public.member_role)
returns void
language plpgsql security definer set search_path = '' as $$
declare old_role public.member_role;
begin
  if not (app.is_platform_admin() or app.can_write(p_tenant, 'owner')) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select role into old_role from public.tenant_members where tenant_id = p_tenant and user_id = p_user for update;
  if not found then raise exception 'member not found' using errcode = 'P0002'; end if;
  if old_role = 'owner' and p_role <> 'owner'
     and (select count(*) from public.tenant_members where tenant_id = p_tenant and role = 'owner') = 1 then
    raise exception 'a business must keep at least one owner' using errcode = '23514';
  end if;
  update public.tenant_members set role = p_role where tenant_id = p_tenant and user_id = p_user;
  perform app.audit('member.role_changed', p_tenant, 'user', p_user::text,
    jsonb_build_object('from', old_role, 'to', p_role));
end $$;

create function public.remove_member(p_tenant uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare old_role public.member_role;
begin
  select role into old_role from public.tenant_members where tenant_id = p_tenant and user_id = p_user for update;
  if not found then raise exception 'member not found' using errcode = 'P0002'; end if;
  -- owners can remove anyone; admins can remove staff and viewers; platform admins anyone.
  if not (app.is_platform_admin()
          or app.can_write(p_tenant, 'owner')
          or (app.can_write(p_tenant, 'admin') and app.role_rank(old_role) < app.role_rank('admin'))) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if old_role = 'owner'
     and (select count(*) from public.tenant_members where tenant_id = p_tenant and role = 'owner') = 1 then
    raise exception 'a business must keep at least one owner' using errcode = '23514';
  end if;
  delete from public.tenant_members where tenant_id = p_tenant and user_id = p_user;
  perform app.audit('member.removed', p_tenant, 'user', p_user::text, jsonb_build_object('role', old_role));
end $$;

create function public.start_impersonation(p_tenant uuid, p_reason text)
returns public.admin_impersonations
language plpgsql security definer set search_path = '' as $$
declare imp public.admin_impersonations;
begin
  if not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.admin_impersonations set ended_at = now()
    where admin_id = auth.uid() and ended_at is null;
  insert into public.admin_impersonations (admin_id, tenant_id, reason)
  values (auth.uid(), p_tenant, trim(p_reason)) returning * into imp;
  perform app.audit('impersonation.started', p_tenant, 'tenant', p_tenant::text,
    jsonb_build_object('reason', imp.reason), imp.id);
  return imp;
end $$;

create function public.end_impersonation(p_impersonation uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare imp public.admin_impersonations;
begin
  update public.admin_impersonations set ended_at = now()
    where id = p_impersonation and admin_id = auth.uid() and ended_at is null
    returning * into imp;
  if found then
    perform app.audit('impersonation.ended', imp.tenant_id, 'tenant', imp.tenant_id::text, '{}'::jsonb, imp.id);
  end if;
end $$;

-- Lets the server record sensitive actions it performs (e.g. data exports) as the caller.
create function public.record_audit_event(p_tenant uuid, p_action text, p_target_type text default null,
  p_target_id text default null, p_metadata jsonb default '{}'::jsonb, p_impersonation uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_action !~ '^[a-z_]+\.[a-z_]+$' then
    raise exception 'invalid action name' using errcode = '22023';
  end if;
  if not (app.is_platform_admin() or (p_tenant is not null and app.has_tenant_role(p_tenant, 'viewer'))) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_impersonation is not null and not exists (
    select 1 from public.admin_impersonations i
    where i.id = p_impersonation and i.admin_id = auth.uid()) then
    raise exception 'invalid impersonation' using errcode = '42501';
  end if;
  perform app.audit(p_action, p_tenant, p_target_type, p_target_id, p_metadata, p_impersonation);
end $$;

revoke all on function
  public.admin_create_tenant(text, text, text, text),
  public.admin_set_tenant_status(uuid, public.tenant_status, text),
  public.create_invitation(uuid, text, public.member_role, text),
  public.revoke_invitation(uuid),
  public.accept_invitation(text),
  public.set_member_role(uuid, uuid, public.member_role),
  public.remove_member(uuid, uuid),
  public.start_impersonation(uuid, text),
  public.end_impersonation(uuid),
  public.record_audit_event(uuid, text, text, text, jsonb, uuid)
from public, anon;
grant execute on function
  public.admin_create_tenant(text, text, text, text),
  public.admin_set_tenant_status(uuid, public.tenant_status, text),
  public.create_invitation(uuid, text, public.member_role, text),
  public.revoke_invitation(uuid),
  public.accept_invitation(text),
  public.set_member_role(uuid, uuid, public.member_role),
  public.remove_member(uuid, uuid),
  public.start_impersonation(uuid, text),
  public.end_impersonation(uuid),
  public.record_audit_event(uuid, text, text, text, jsonb, uuid)
to authenticated, service_role;

-- Internal helper functions are not callable by anon at all.
revoke all on function app.set_updated_at(), app.handle_new_user() from public;
