-- Phase 5: customer editor.
--
-- Two rules, both enforced here so they hold whatever the app does:
--   1. A site can be "content only" (sites.editing = 'content'). Then the business can change
--      the words, photos, links and SEO of existing blocks, but not the page list, page
--      addresses, block order, block types, layouts or the design. Only a platform admin
--      can switch a site between 'full' and 'content'. Existing sites stay 'full'.
--   2. Staff can now edit page drafts, always with the content-only limits. Publishing,
--      restoring and design stay with owners and admins.
-- Restoring an earlier published version is allowed in content-only mode, because it only
-- brings back something that was live before.

create type public.site_editing as enum ('full', 'content');

alter table public.sites add column editing public.site_editing not null default 'full';

-- ---------------------------------------------------------------- the content-only check
-- Structure of one page's blocks: id, type and hidden, in order.
create function app.section_shape(p_sections jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(s ->> 'id', s ->> 'type', coalesce((s ->> 'hidden')::boolean, false)) order by n), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p_sections) = 'array' then p_sections else '[]'::jsonb end) with ordinality as e(s, n)
$$;

-- True when a block that had a layout (variant) now has a different one. A block saved
-- before it had a layout may gain the default one.
create function app.section_layout_changed(p_old jsonb, p_new jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(p_old) = 'array' then p_old else '[]'::jsonb end) with ordinality as o(s, n)
    join jsonb_array_elements(case when jsonb_typeof(p_new) = 'array' then p_new else '[]'::jsonb end) with ordinality as w(s, n) using (n)
    where o.s -> 'data' ->> 'variant' is not null
      and (o.s -> 'data' ->> 'variant') is distinct from (w.s -> 'data' ->> 'variant'))
$$;

-- True when the signed-in user may change this site's structure and design. Staff never can,
-- so they always get the content-only limits, even on a 'full' site.
create function app.can_edit_structure(p_tenant uuid, p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_platform_admin()
      or (app.can_write(p_tenant, 'admin')
          and exists (select 1 from public.sites s where s.id = p_site and s.editing = 'full'))
$$;

create function app.pages_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- No signed-in user (service-role jobs, the SQL editor) and restore_page_version() skip the check.
  if auth.uid() is null or current_setting('app.restoring_version', true) = 'on' then
    return coalesce(new, old);
  end if;
  if app.can_edit_structure(coalesce(new.tenant_id, old.tenant_id), coalesce(new.site_id, old.site_id)) then
    return coalesce(new, old);
  end if;
  if tg_op <> 'UPDATE' then
    raise exception 'This website''s pages are managed by Nexora. Ask us to add or remove a page.'
      using errcode = '42501';
  end if;
  if new.path is distinct from old.path
     or new.position is distinct from old.position
     or new.show_in_nav is distinct from old.show_in_nav
     or new.noindex is distinct from old.noindex then
    raise exception 'Page address, order and menu settings are managed by Nexora on this website.'
      using errcode = '42501';
  end if;
  if app.section_shape(new.sections) is distinct from app.section_shape(old.sections)
     or app.section_layout_changed(old.sections, new.sections) then
    raise exception 'You can change the words and photos in each block, but not add, remove, move, hide or restyle blocks on this website.'
      using errcode = '42501';
  end if;
  return new;
end $$;

create trigger pages_guard before insert or update or delete on public.pages
  for each row execute function app.pages_guard();

-- Design (theme) changes need structure rights; site settings (business details, SEO) do not.
create function app.sites_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or app.is_platform_admin() then return new; end if;
  if new.editing is distinct from old.editing then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if new.theme is distinct from old.theme and old.editing = 'content' then
    raise exception 'This website''s design is managed by Nexora.' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger sites_guard before update on public.sites
  for each row execute function app.sites_guard();

-- ---------------------------------------------------------------- staff may edit drafts
drop policy pages_update on public.pages;
create policy pages_update on public.pages for update to authenticated
  using (app.can_write(tenant_id, 'staff')) with check (app.can_write(tenant_id, 'staff'));

-- ---------------------------------------------------------------- restore
create or replace function public.restore_page_version(p_version uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v public.page_versions;
begin
  select * into v from public.page_versions where id = p_version;
  if not found or not app.can_write(v.tenant_id, 'admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  perform set_config('app.restoring_version', 'on', true);
  update public.pages
     set title = v.content ->> 'title',
         seo = coalesce(v.content -> 'seo', '{}'::jsonb),
         noindex = coalesce((v.content ->> 'noindex')::boolean, false),
         sections = coalesce(v.content -> 'sections', '[]'::jsonb)
   where id = v.page_id;
  perform set_config('app.restoring_version', 'off', true);
  perform app.audit('page.version_restored', v.tenant_id, 'page', v.page_id::text,
    jsonb_build_object('version', v.id));
end $$;

-- ---------------------------------------------------------------- platform admin switch
create function public.admin_set_site_editing(p_site uuid, p_editing public.site_editing)
returns void
language plpgsql security definer set search_path = '' as $$
declare s public.sites;
begin
  if not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into s from public.sites where id = p_site for update;
  if not found then raise exception 'site not found' using errcode = 'P0002'; end if;
  update public.sites set editing = p_editing where id = s.id;
  perform app.audit('site.editing_changed', s.tenant_id, 'site', s.id::text,
    jsonb_build_object('from', s.editing, 'to', p_editing));
end $$;

revoke all on function public.admin_set_site_editing(uuid, public.site_editing) from public, anon;
grant execute on function public.admin_set_site_editing(uuid, public.site_editing) to authenticated;
revoke all on function app.section_shape(jsonb) from public, anon;
revoke all on function app.section_layout_changed(jsonb, jsonb) from public, anon;
revoke all on function app.can_edit_structure(uuid, uuid) from public, anon;
grant execute on function app.can_edit_structure(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- staff may add photos
-- Staff can pick and upload images for their edits. Deleting images stays with owners and admins.
drop policy "nexora site-media upload" on storage.objects;
create policy "nexora site-media upload" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'site-media'
    and name ~ '^[0-9a-f-]{36}/[a-z0-9][a-z0-9-]{0,80}\.(jpg|jpeg|png|webp|gif|avif)$'
    and app.can_write(app.media_tenant(name), 'staff'));
