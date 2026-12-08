-- Phase 2: website engine. Sites, pages, published page versions and domains.
--
-- How content flows:
--   * Editors change a page's draft fields (title, seo, noindex, sections) on public.pages.
--   * publish_site() snapshots every changed page into public.page_versions and points
--     pages.published_version_id at the snapshot. Published versions are never edited.
--   * The public website only ever reads published snapshots, through site_public() and
--     site_public_page(). Anonymous visitors have no grants on any table.
--   * Structure (page path, nav order, show in nav) applies immediately; content waits for publish.
--
-- Isolation: every table has tenant_id, RLS forced, and composite foreign keys
-- (child.site_id, child.tenant_id) -> parent (id, tenant_id), so a row can never point at
-- another tenant's site or page even if a policy were wrong.

create type public.site_status as enum ('draft', 'live', 'offline');
create type public.domain_status as enum ('pending', 'active', 'failed');

-- ---------------------------------------------------------------- sites
create table public.sites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$'),
  status public.site_status not null default 'draft',
  theme jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  published_theme jsonb,
  published_settings jsonb,
  published_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id)
);
create index sites_tenant_idx on public.sites (tenant_id);
create index sites_created_by_idx on public.sites (created_by);
create trigger sites_updated_at before update on public.sites
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------- pages
create table public.pages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  site_id uuid not null,
  -- '' is the home page; otherwise lowercase words separated by - and /.
  path text not null check (path ~ '^(|[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*)$'
                            and char_length(path) <= 200),
  title text not null check (char_length(title) between 1 and 120),
  seo jsonb not null default '{}'::jsonb,
  noindex boolean not null default false,
  show_in_nav boolean not null default true,
  position integer not null default 0,
  sections jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
  published_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (site_id, path),
  unique (id, tenant_id),
  foreign key (site_id, tenant_id) references public.sites (id, tenant_id) on delete cascade
);
create index pages_tenant_idx on public.pages (tenant_id);
create trigger pages_updated_at before update on public.pages
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------- page_versions
create table public.page_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  page_id uuid not null,
  content jsonb not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (page_id, tenant_id) references public.pages (id, tenant_id) on delete cascade
);
create index page_versions_page_idx on public.page_versions (page_id, created_at desc);
create index page_versions_tenant_idx on public.page_versions (tenant_id);
create index page_versions_created_by_idx on public.page_versions (created_by);

alter table public.pages add constraint pages_published_version_fk
  foreign key (published_version_id) references public.page_versions (id) on delete set null;
create index pages_published_version_idx on public.pages (published_version_id);

-- ---------------------------------------------------------------- domains
create table public.domains (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  site_id uuid not null,
  hostname text not null unique check (
    hostname = lower(hostname)
    and hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
    and char_length(hostname) <= 253),
  is_primary boolean not null default false,
  status public.domain_status not null default 'pending',
  status_detail jsonb not null default '{}'::jsonb,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (site_id, tenant_id) references public.sites (id, tenant_id) on delete cascade
);
create index domains_site_idx on public.domains (site_id);
create index domains_tenant_idx on public.domains (tenant_id);
create unique index domains_one_primary_per_site on public.domains (site_id) where is_primary;

-- ---------------------------------------------------------------- RLS + grants
alter table public.sites enable row level security;
alter table public.sites force row level security;
alter table public.pages enable row level security;
alter table public.pages force row level security;
alter table public.page_versions enable row level security;
alter table public.page_versions force row level security;
alter table public.domains enable row level security;
alter table public.domains force row level security;

revoke all on public.sites, public.pages, public.page_versions, public.domains from anon, authenticated;

-- Website editing needs the admin role (owners and admins), on an active business.
grant select on public.sites to authenticated;
grant insert (tenant_id, name, slug, theme, settings) on public.sites to authenticated;
grant update (name, theme, settings) on public.sites to authenticated;
create policy sites_select on public.sites for select to authenticated
  using (app.can_read(tenant_id));
create policy sites_insert on public.sites for insert to authenticated
  with check (app.can_write(tenant_id, 'admin'));
create policy sites_update on public.sites for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));

grant select, delete on public.pages to authenticated;
grant insert (tenant_id, site_id, path, title, seo, noindex, show_in_nav, position, sections)
  on public.pages to authenticated;
grant update (path, title, seo, noindex, show_in_nav, position, sections) on public.pages to authenticated;
create policy pages_select on public.pages for select to authenticated
  using (app.can_read(tenant_id));
create policy pages_insert on public.pages for insert to authenticated
  with check (app.can_write(tenant_id, 'admin'));
create policy pages_update on public.pages for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));
create policy pages_delete on public.pages for delete to authenticated
  using (app.can_write(tenant_id, 'admin'));

-- Versions are written only by publish_site(); members can read their history.
grant select on public.page_versions to authenticated;
create policy page_versions_select on public.page_versions for select to authenticated
  using (app.can_read(tenant_id));

-- Domains are managed by platform admins through functions (and by server jobs that
-- check DNS with the service role); members can see them.
grant select on public.domains to authenticated;
create policy domains_select on public.domains for select to authenticated
  using (app.can_read(tenant_id));

-- ---------------------------------------------------------------- publishing
create function app.page_snapshot(p public.pages) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('title', p.title, 'seo', p.seo, 'noindex', p.noindex, 'sections', p.sections)
$$;

-- Publishes the site's theme, settings and every page whose draft differs from what is live.
create function public.publish_site(p_site uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.sites; p public.pages; snap jsonb; live jsonb; v_id uuid; n integer := 0;
begin
  select * into s from public.sites where id = p_site for update;
  if not found or not app.can_write(s.tenant_id, 'admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  for p in select * from public.pages where site_id = s.id for update loop
    snap := app.page_snapshot(p);
    select content into live from public.page_versions where id = p.published_version_id;
    if live is distinct from snap then
      insert into public.page_versions (tenant_id, page_id, content, created_by)
      values (s.tenant_id, p.id, snap, auth.uid()) returning id into v_id;
      update public.pages set published_version_id = v_id where id = p.id;
      n := n + 1;
    end if;
  end loop;
  update public.sites
     set published_theme = theme, published_settings = settings, status = 'live', published_at = now()
   where id = s.id;
  perform app.audit('site.published', s.tenant_id, 'site', s.id::text, jsonb_build_object('pages_changed', n));
  return n;
end $$;

create function public.unpublish_site(p_site uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare s public.sites;
begin
  select * into s from public.sites where id = p_site;
  if not found or not app.can_write(s.tenant_id, 'admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.sites set status = 'offline' where id = s.id;
  perform app.audit('site.unpublished', s.tenant_id, 'site', s.id::text, '{}'::jsonb);
end $$;

-- Copies an earlier published version back into the page's draft.
create function public.restore_page_version(p_version uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v public.page_versions;
begin
  select * into v from public.page_versions where id = p_version;
  if not found or not app.can_write(v.tenant_id, 'admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.pages
     set title = v.content ->> 'title',
         seo = coalesce(v.content -> 'seo', '{}'::jsonb),
         noindex = coalesce((v.content ->> 'noindex')::boolean, false),
         sections = coalesce(v.content -> 'sections', '[]'::jsonb)
   where id = v.page_id;
  perform app.audit('page.version_restored', v.tenant_id, 'page', v.page_id::text,
    jsonb_build_object('version', v.id));
end $$;

-- ---------------------------------------------------------------- domains (platform admin)
create function public.admin_add_domain(p_site uuid, p_hostname text, p_primary boolean default false)
returns public.domains
language plpgsql security definer set search_path = '' as $$
declare s public.sites; d public.domains;
begin
  if not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into s from public.sites where id = p_site;
  if not found then raise exception 'site not found' using errcode = 'P0002'; end if;
  if p_primary then
    update public.domains set is_primary = false where site_id = s.id and is_primary;
  end if;
  insert into public.domains (tenant_id, site_id, hostname, is_primary)
  values (s.tenant_id, s.id, lower(trim(trailing '.' from trim(p_hostname))), p_primary)
  returning * into d;
  perform app.audit('domain.added', s.tenant_id, 'domain', d.id::text, jsonb_build_object('hostname', d.hostname));
  return d;
end $$;

create function public.admin_set_primary_domain(p_domain uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare d public.domains;
begin
  if not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into d from public.domains where id = p_domain;
  if not found then raise exception 'domain not found' using errcode = 'P0002'; end if;
  update public.domains set is_primary = false where site_id = d.site_id and is_primary;
  update public.domains set is_primary = true where id = d.id;
  perform app.audit('domain.primary_set', d.tenant_id, 'domain', d.id::text, jsonb_build_object('hostname', d.hostname));
end $$;

create function public.admin_remove_domain(p_domain uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare d public.domains;
begin
  if not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  delete from public.domains where id = p_domain returning * into d;
  if not found then raise exception 'domain not found' using errcode = 'P0002'; end if;
  perform app.audit('domain.removed', d.tenant_id, 'domain', d.id::text, jsonb_build_object('hostname', d.hostname));
end $$;

-- ---------------------------------------------------------------- public read (anon)
-- Returns the published site for a hostname (contains a dot) or a site slug, or null when
-- there is no such site, it is not live, or its business is not active. Only published
-- snapshots and the business's public contact details are returned.
create function public.site_public(p_key text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (
    select si.* from public.sites si
    join public.tenants t on t.id = si.tenant_id and t.status = 'active'
    where si.status = 'live'
      and (case when position('.' in p_key) > 0
                then si.id = (select d.site_id from public.domains d where d.hostname = lower(p_key))
                else si.slug = lower(p_key) end)
  )
  select jsonb_build_object(
    'id', s.id,
    'slug', s.slug,
    'name', s.name,
    'theme', coalesce(s.published_theme, '{}'::jsonb),
    'settings', coalesce(s.published_settings, '{}'::jsonb),
    'published_at', s.published_at,
    'primary_domain', (select d.hostname from public.domains d where d.site_id = s.id and d.is_primary),
    'business', (
      select jsonb_build_object(
        'name', t.name, 'industry', t.industry, 'timezone', t.timezone,
        'legal_name', b.legal_name, 'phone', b.phone, 'email', b.email,
        'address_line1', b.address_line1, 'address_line2', b.address_line2, 'city', b.city,
        'region', b.region, 'postal_code', b.postal_code, 'country', b.country,
        'service_area', b.service_area, 'hours', b.hours, 'social', b.social)
      from public.tenants t left join public.business_profiles b on b.tenant_id = t.id
      where t.id = s.tenant_id),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'path', p.path, 'title', v.content ->> 'title', 'show_in_nav', p.show_in_nav,
               'noindex', coalesce((v.content ->> 'noindex')::boolean, false),
               'updated_at', v.created_at)
             order by p.position, p.path)
      from public.pages p join public.page_versions v on v.id = p.published_version_id
      where p.site_id = s.id), '[]'::jsonb))
  from s
$$;

create function public.site_public_page(p_site uuid, p_path text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('path', p.path, 'content', v.content, 'published_at', v.created_at)
  from public.pages p
  join public.page_versions v on v.id = p.published_version_id
  join public.sites s on s.id = p.site_id and s.status = 'live'
  join public.tenants t on t.id = s.tenant_id and t.status = 'active'
  where p.site_id = p_site and p.path = p_path
$$;

-- ---------------------------------------------------------------- function grants
revoke all on function
  app.page_snapshot(public.pages),
  public.publish_site(uuid),
  public.unpublish_site(uuid),
  public.restore_page_version(uuid),
  public.admin_add_domain(uuid, text, boolean),
  public.admin_set_primary_domain(uuid),
  public.admin_remove_domain(uuid),
  public.site_public(text),
  public.site_public_page(uuid, text)
from public, anon;

grant execute on function
  public.publish_site(uuid),
  public.unpublish_site(uuid),
  public.restore_page_version(uuid),
  public.admin_add_domain(uuid, text, boolean),
  public.admin_set_primary_domain(uuid),
  public.admin_remove_domain(uuid)
to authenticated, service_role;

grant execute on function app.page_snapshot(public.pages) to authenticated, service_role;

grant execute on function public.site_public(text), public.site_public_page(uuid, text)
  to anon, authenticated, service_role;
