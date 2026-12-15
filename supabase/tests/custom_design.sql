-- Custom design tests: only platform admins set pages.custom_html, publishing snapshots it
-- (without touching pages that have none), and site_custom_paths reports live custom pages.
-- Runs in one transaction and ROLLS BACK, so it is safe on any database with the migrations applied.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/custom_design.sql

begin;

create schema nx_cd;

create function nx_cd.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_cd.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;

create function nx_cd.expect_error(sql text, label text, pattern text default null) returns void language plpgsql as $$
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

create function nx_cd.expect(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', label; end if;
end $$;

grant usage on schema nx_cd to authenticated, anon, service_role;
grant execute on all functions in schema nx_cd to authenticated, anon, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000c0d0a', 'admin-cd@nexora.test'),
  ('00000000-0000-0000-0000-0000000c0da1', 'owner-cd@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-0000000c0d0a';

select nx_cd.as_user('00000000-0000-0000-0000-0000000c0d0a');
create temp table cd_ids as select (public.admin_create_tenant('Task Help', 'task-help-cd')).id as a;
grant select on cd_ids to authenticated, anon;
select public.create_invitation((select a from cd_ids), 'owner-cd@nexora.test', 'owner', repeat('e', 64));
select nx_cd.as_user('00000000-0000-0000-0000-0000000c0da1'); select public.accept_invitation(repeat('e', 64));

-- The owner makes a normal block site and publishes it ---------------------------------------
insert into public.sites (tenant_id, name, slug) values ((select a from cd_ids), 'Task Help', 'task-help-cd-site');
create temp table cd_site as select id from public.sites where slug = 'task-help-cd-site';
grant select on cd_site to authenticated, anon;
insert into public.pages (tenant_id, site_id, path, title, sections) values
  ((select a from cd_ids), (select id from cd_site), '', 'Home', '[]'),
  ((select a from cd_ids), (select id from cd_site), 'about', 'About', '[]');
create temp table cd_home as select id from public.pages where path = '' and site_id = (select id from cd_site);
grant select on cd_home to authenticated, anon;
select nx_cd.expect(public.publish_site((select id from cd_site)) = 2, 'First publish creates both pages');
select nx_cd.expect(not ((select content from public.page_versions v join public.pages p on p.published_version_id = v.id where p.id = (select id from cd_home)) ? 'customHtml'),
  'Block pages keep the old snapshot shape');

-- Owners cannot set, change or insert custom HTML ---------------------------------------------
select nx_cd.expect_error($$update public.pages set custom_html = '<html><body>x</body></html>' where id = (select id from cd_home)$$,
  'Owner cannot add a custom design', 'managed by Nexora');
select nx_cd.expect_error($$insert into public.pages (tenant_id, site_id, path, title, custom_html) values ((select a from cd_ids), (select id from cd_site), 'sneaky', 'Sneaky', '<html><body>x</body></html>')$$,
  'Owner cannot insert a page with a custom design', 'managed by Nexora|permission denied');
select nx_cd.as_anon();
select nx_cd.expect(public.site_custom_paths('task-help-cd-site') = '{}', 'No custom pages yet');

-- The platform admin sets one; the owner can still edit other fields --------------------------
select nx_cd.as_user('00000000-0000-0000-0000-0000000c0d0a');
update public.pages set custom_html = '<!doctype html><html><head></head><body>Task Help</body></html>' where id = (select id from cd_home);
select nx_cd.as_user('00000000-0000-0000-0000-0000000c0da1');
update public.pages set title = 'Home page' where id = (select id from cd_home);
select nx_cd.expect((select custom_html like '%Task Help%' from public.pages where id = (select id from cd_home)), 'Owner edits leave the custom design alone');
select nx_cd.expect_error($$update public.pages set custom_html = null where id = (select id from cd_home)$$,
  'Owner cannot remove the custom design either', 'managed by Nexora');

-- Draft only until published, then reported to the router -------------------------------------
select nx_cd.as_anon();
select nx_cd.expect(public.site_custom_paths('task-help-cd-site') = '{}', 'Unpublished custom design is not live');
select nx_cd.as_user('00000000-0000-0000-0000-0000000c0da1');
select nx_cd.expect(public.publish_site((select id from cd_site)) = 1, 'Publishing only creates a version for the changed page');
select nx_cd.as_anon();
select nx_cd.expect(public.site_custom_paths('task-help-cd-site') = '{""}', 'Live custom home page is reported');
select nx_cd.expect(public.site_custom_paths('TASK-HELP-CD-SITE') = '{""}', 'Lookup ignores case');
select nx_cd.expect((public.site_public_page((select id from cd_site), '') -> 'content' ->> 'customHtml') like '%Task Help%', 'Public page content carries the document');

-- Offline sites report nothing --------------------------------------------------------------
select nx_cd.as_user('00000000-0000-0000-0000-0000000c0da1');
select public.unpublish_site((select id from cd_site));
select nx_cd.as_anon();
select nx_cd.expect(public.site_custom_paths('task-help-cd-site') = '{}', 'Offline site has no live custom pages');

reset role;
select 'custom design tests PASSED';
rollback;
