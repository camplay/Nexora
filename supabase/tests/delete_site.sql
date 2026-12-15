-- Delete-site tests: who may delete, the typed confirmation, what goes and what stays.
-- Runs in one transaction and ROLLS BACK.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/delete_site.sql

begin;

create schema nx_del;

create function nx_del.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_del.expect_error(sql text, label text, pattern text default null) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    if pattern is not null and sqlerrm !~ pattern then
      raise exception 'FAIL: % (refused, but with "%" instead of %)', label, sqlerrm, pattern;
    end if;
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;

create function nx_del.expect(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', label; end if;
end $$;

grant usage on schema nx_del to authenticated, anon, service_role;
grant execute on all functions in schema nx_del to authenticated, anon, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';

select nx_del.as_user('00000000-0000-0000-0000-00000000000a');
create temp table d_ids as
  select (public.admin_create_tenant('Acme Lawn', 'acme-lawn')).id as a,
         (public.admin_create_tenant('Bright Detail', 'bright-detail')).id as b;
grant select on d_ids to authenticated, service_role;
select public.create_invitation((select a from d_ids), 'owner-a@nexora.test', 'owner', repeat('a', 64));
select public.create_invitation((select a from d_ids), 'admin-a@nexora.test', 'admin', repeat('c', 64));
select public.create_invitation((select b from d_ids), 'owner-b@nexora.test', 'owner', repeat('b', 64));
select nx_del.as_user('00000000-0000-0000-0000-0000000000a1'); select public.accept_invitation(repeat('a', 64));
select nx_del.as_user('00000000-0000-0000-0000-0000000000a3'); select public.accept_invitation(repeat('c', 64));
select nx_del.as_user('00000000-0000-0000-0000-0000000000b1'); select public.accept_invitation(repeat('b', 64));

select nx_del.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.sites (tenant_id, name, slug) values
  ((select a from d_ids), 'Old Site', 'acme-old'),
  ((select a from d_ids), 'Second Site', 'acme-second');
insert into public.pages (tenant_id, site_id, path, title) select (select a from d_ids), id, '', 'Home' from public.sites where slug in ('acme-old', 'acme-second');
select public.publish_site((select id from public.sites where slug = 'acme-old'));
create temp table d_sites as select
  (select id from public.sites where slug = 'acme-old') as old,
  (select id from public.sites where slug = 'acme-second') as second;
grant select on d_sites to authenticated, anon, service_role;

reset role;
insert into public.domains (tenant_id, site_id, hostname) values ((select a from d_ids), (select old from d_sites), 'www.acme-old.test');
insert into public.contacts (tenant_id, name, phone) values ((select a from d_ids), 'Pat Lee', '+12085550101');
insert into public.form_submissions (tenant_id, site_id, contact_id, page, payload)
  select (select a from d_ids), (select old from d_sites), id, '/contact', '{}'::jsonb from public.contacts where name = 'Pat Lee';
insert into public.site_page_views (tenant_id, site_id, day, path, source, medium, campaign, views)
  values ((select a from d_ids), (select old from d_sites), current_date, '/', '', '', '', 3);

-- Who may delete --------------------------------------------------------------------------
select nx_del.as_user('00000000-0000-0000-0000-0000000000a3');
select nx_del.expect_error(format($$select public.delete_site(%L, 'Old Site')$$, (select old from d_sites)), 'Business admins (not owners) cannot delete a site', 'not authorized');
select nx_del.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_del.expect_error(format($$select public.delete_site(%L, 'Old Site')$$, (select old from d_sites)), 'Another business''s owner cannot delete it', 'not authorized');
set local role anon;
select nx_del.expect_error(format($$select public.delete_site(%L, 'Old Site')$$, (select old from d_sites)), 'Visitors cannot delete sites');
reset role;
select nx_del.as_user('00000000-0000-0000-0000-0000000000a1');
select nx_del.expect_error('delete from public.sites', 'Sites cannot be deleted directly, only through delete_site');
reset role;
select nx_del.expect((select count(*) = 2 from public.sites where tenant_id = (select a from d_ids)), 'Nothing deleted so far');

-- Confirmation ----------------------------------------------------------------------------
select nx_del.as_user('00000000-0000-0000-0000-0000000000a1');
select nx_del.expect_error(format($$select public.delete_site(%L, 'Old')$$, (select old from d_sites)), 'A wrong name is refused', 'confirmation');

-- Owner deletes ---------------------------------------------------------------------------
create temp table d_result as select public.delete_site((select old from d_sites), '  old site ') as r;
select nx_del.expect((select r ->> 'slug' = 'acme-old' and r -> 'hostnames' = '["www.acme-old.test"]'::jsonb from d_result), 'Returns the slug and domains to clean up');
reset role;
select nx_del.expect((select not exists (select 1 from public.sites where id = (select old from d_sites))), 'The site is gone');
select nx_del.expect((select not exists (select 1 from public.pages where site_id = (select old from d_sites))), 'Its pages are gone');
select nx_del.expect((select not exists (select 1 from public.domains where hostname = 'www.acme-old.test')), 'Its domains are gone');
select nx_del.expect((select not exists (select 1 from public.site_page_views where site_id = (select old from d_sites))), 'Its visit counts are gone');
select nx_del.expect((select count(*) = 1 from public.form_submissions where tenant_id = (select a from d_ids) and site_id is null and page = '/contact'), 'Website enquiries are kept');
select nx_del.expect((select exists (select 1 from public.audit_log where action = 'site.deleted' and metadata ->> 'slug' = 'acme-old')), 'The deletion is audited');
select nx_del.expect((select exists (select 1 from public.sites where id = (select second from d_sites))), 'Other sites are untouched');

-- Platform admin deletes ------------------------------------------------------------------
select nx_del.as_user('00000000-0000-0000-0000-00000000000a');
select public.delete_site((select second from d_sites), 'Second Site');
reset role;
select nx_del.expect((select not exists (select 1 from public.sites where id = (select second from d_sites))), 'Platform admins can delete any business''s site');

select 'ALL DELETE SITE CHECKS PASSED' as result;
rollback;
