-- Delete a website for good.
-- Owners of the business and Nexora platform admins can delete one of its websites. The
-- caller must type the site's name to confirm. Pages, versions, domains and visit counts go
-- with it. Website enquiries are kept (they belong to leads and contacts); they just lose
-- their link to the deleted site. Appointments already keep theirs as null.

alter table public.form_submissions alter column site_id drop not null;
alter table public.form_submissions drop constraint form_submissions_site_id_tenant_id_fkey;
alter table public.form_submissions
  add constraint form_submissions_site_id_tenant_id_fkey
  foreign key (site_id, tenant_id) references public.sites (id, tenant_id) on delete set null (site_id);

-- Pages go with their site. The pages guard runs per page during that cascade, when the site
-- row is already gone, so delete_site() marks the transaction and the guard lets it through.
-- (Same function as in 20261209100000_customer_editor, plus the app.deleting_site check.)
create or replace function app.pages_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- No signed-in user (service-role jobs, the SQL editor), restore_page_version() and
  -- delete_site() skip the check.
  if auth.uid() is null or current_setting('app.restoring_version', true) = 'on'
     or (tg_op = 'DELETE' and current_setting('app.deleting_site', true) = old.site_id::text) then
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

create function public.delete_site(p_site uuid, p_confirm text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sites; v_hosts text[];
begin
  select * into s from public.sites where id = p_site for update;
  if not found or not (app.is_platform_admin() or app.can_write(s.tenant_id, 'owner')) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if lower(btrim(coalesce(p_confirm, ''))) <> lower(btrim(s.name)) then
    raise exception 'confirmation does not match the site name' using errcode = '22023';
  end if;
  select coalesce(array_agg(hostname order by hostname), '{}') into v_hosts from public.domains where site_id = s.id;
  perform set_config('app.deleting_site', s.id::text, true);
  delete from public.sites where id = s.id;
  perform set_config('app.deleting_site', '', true);
  perform app.audit('site.deleted', s.tenant_id, 'site', s.id::text,
    jsonb_build_object('name', s.name, 'slug', s.slug, 'status', s.status, 'hostnames', to_jsonb(v_hosts)));
  return jsonb_build_object('slug', s.slug, 'hostnames', to_jsonb(v_hosts));
end $$;

revoke all on function public.delete_site(uuid, text) from public, anon;
grant execute on function public.delete_site(uuid, text) to authenticated, service_role;
