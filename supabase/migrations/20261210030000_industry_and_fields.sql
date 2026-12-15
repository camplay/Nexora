-- Command Center milestone 5: industry starter setup and custom fields.
--
--   business_profiles.ai_notes   the owner's own notes for AI ("we don't do same-day jobs",
--                                "always mention the 1-year warranty"). Read with the business
--                                facts in every AI request; admins edit them in Settings.
--   custom_fields                a business's own fields on customers and leads (gate code,
--                                lot size, vehicle). Everyone reads; admins add and remove.
--   contacts.custom, leads.custom  the values, keyed by field id. The app checks each value
--                                against its field; the database checks the shape and size.
--
-- The industry starter setup itself (services, automations switched off, suggested fields
-- and AI notes) is applied by the app as the signed-in admin, through the same RLS as doing
-- it by hand, so it needs nothing here.

-- ---------------------------------------------------------------- AI notes
alter table public.business_profiles add column ai_notes text
  check (ai_notes is null or char_length(ai_notes) <= 2000);
grant update (ai_notes) on public.business_profiles to authenticated;

-- ---------------------------------------------------------------- custom fields
create function app.field_options_ok(p_kind text, p_options text[]) returns boolean
language sql immutable set search_path = '' as $$
  select case when p_kind = 'choice' then
      coalesce(cardinality(p_options) between 2 and 20, false)
      and array_position(p_options, null) is null
      and not exists (select 1 from unnest(p_options) o where char_length(trim(o)) not between 1 and 60)
    else coalesce(cardinality(p_options), 0) = 0 end
$$;

create table public.custom_fields (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  entity text not null check (entity in ('contact', 'lead')),
  label text not null check (char_length(trim(label)) between 1 and 60),
  kind text not null check (kind in ('text', 'number', 'date', 'choice', 'yes_no')),
  -- Choices for kind 'choice' (2 to 20, each up to 60 characters); empty otherwise.
  options text[] not null default '{}',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, entity, label),
  check (app.field_options_ok(kind, options))
);
create index custom_fields_tenant_idx on public.custom_fields (tenant_id, entity, position);

-- At most 30 fields per business for customers, and 30 for leads.
create function app.custom_fields_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.custom_fields where tenant_id = new.tenant_id and entity = new.entity) >= 30 then
    raise exception 'You can have up to 30 custom fields here.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger custom_fields_cap before insert on public.custom_fields
  for each row execute function app.custom_fields_cap();

alter table public.custom_fields enable row level security;
alter table public.custom_fields force row level security;
revoke all on public.custom_fields from anon, authenticated;
grant select, delete on public.custom_fields to authenticated;
grant insert (tenant_id, entity, label, kind, options, position) on public.custom_fields to authenticated;
grant update (label, options, position) on public.custom_fields to authenticated;
create policy custom_fields_select on public.custom_fields for select to authenticated
  using ((select app.can_read(tenant_id)));
create policy custom_fields_insert on public.custom_fields for insert to authenticated
  with check ((select app.can_write(tenant_id, 'admin')));
create policy custom_fields_update on public.custom_fields for update to authenticated
  using ((select app.can_write(tenant_id, 'admin'))) with check ((select app.can_write(tenant_id, 'admin')));
create policy custom_fields_delete on public.custom_fields for delete to authenticated
  using ((select app.can_write(tenant_id, 'admin')));

-- Values: an object of field id -> text (up to 500 characters), number or true/false.
create function app.custom_values_ok(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'object'
     and pg_column_size(p) <= 16000
     and not exists (
       select 1 from jsonb_each(p) e
       where e.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or jsonb_typeof(e.value) not in ('string', 'number', 'boolean')
          or (jsonb_typeof(e.value) = 'string' and char_length(e.value #>> '{}') > 500))
$$;

alter table public.contacts add column custom jsonb not null default '{}'::jsonb check (app.custom_values_ok(custom));
alter table public.leads add column custom jsonb not null default '{}'::jsonb check (app.custom_values_ok(custom));
-- Same people who may edit a customer or lead may fill in its fields (staff and up, by RLS).
grant update (custom) on public.contacts to authenticated;
grant update (custom) on public.leads to authenticated;

-- ---------------------------------------------------------------- hardening
-- Website page views: a script could invent endless paths or campaign names and fill the
-- table. Existing rows keep counting; past 2,000 different rows for one site on one day, new
-- combinations are no longer added. Otherwise the same as before.
create or replace function public.site_count_view(p_site uuid, p_path text, p_source text, p_medium text, p_campaign text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.sites; v_tz text; v_day date;
  v_path text := left(coalesce(p_path, ''), 300);
  v_source text := lower(left(coalesce(p_source, ''), 100));
  v_medium text := lower(left(coalesce(p_medium, ''), 60));
  v_campaign text := left(coalesce(p_campaign, ''), 100);
begin
  select * into s from public.sites where id = p_site and status = 'live';
  if not found then return false; end if;
  if not exists (select 1 from public.tenants t where t.id = s.tenant_id and t.status = 'active') then return false; end if;
  select timezone into v_tz from public.tenants where id = s.tenant_id;
  v_day := (now() at time zone coalesce(v_tz, 'UTC'))::date;
  update public.site_page_views set views = views + 1
  where site_id = s.id and day = v_day and path = v_path and source = v_source and medium = v_medium and campaign = v_campaign;
  if found then return true; end if;
  if (select count(*) from public.site_page_views where site_id = s.id and day = v_day) >= 2000 then return false; end if;
  insert into public.site_page_views (tenant_id, site_id, day, path, source, medium, campaign, views)
  values (s.tenant_id, s.id, v_day, v_path, v_source, v_medium, v_campaign, 1)
  on conflict (site_id, day, path, source, medium, campaign) do update set views = public.site_page_views.views + 1;
  return true;
end $$;
revoke all on function public.site_count_view(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.site_count_view(uuid, text, text, text, text) to service_role;
