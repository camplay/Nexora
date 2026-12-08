-- Customer editor tests: content-only sites, staff draft edits, the design lock, restore and
-- the platform admin switch. Runs in one transaction and ROLLS BACK, so it is safe on any
-- database with the migrations applied.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/editor.sql

begin;

create schema nx_ed;

create function nx_ed.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_ed.expect_error(sql text, label text, pattern text default null) returns void language plpgsql as $$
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

create function nx_ed.expect(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', label; end if;
end $$;

grant usage on schema nx_ed to authenticated, anon, service_role;
grant execute on all functions in schema nx_ed to authenticated, anon, service_role;

-- Fixtures: business A (owner, staff, viewer, a published site), business B (owner) ----------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'staff-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'viewer-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';

select nx_ed.as_user('00000000-0000-0000-0000-00000000000a');
create temp table e_ids as
  select (public.admin_create_tenant('Acme Lawn', 'acme-lawn')).id as a,
         (public.admin_create_tenant('Bright Detail', 'bright-detail')).id as b;
grant select on e_ids to authenticated;
select public.create_invitation((select a from e_ids), 'owner-a@nexora.test', 'owner', repeat('a', 64));
select public.create_invitation((select a from e_ids), 'staff-a@nexora.test', 'staff', repeat('c', 64));
select public.create_invitation((select a from e_ids), 'viewer-a@nexora.test', 'viewer', repeat('d', 64));
select public.create_invitation((select b from e_ids), 'owner-b@nexora.test', 'owner', repeat('b', 64));
select nx_ed.as_user('00000000-0000-0000-0000-0000000000a1'); select public.accept_invitation(repeat('a', 64));
select nx_ed.as_user('00000000-0000-0000-0000-0000000000a2'); select public.accept_invitation(repeat('c', 64));
select nx_ed.as_user('00000000-0000-0000-0000-0000000000a3'); select public.accept_invitation(repeat('d', 64));
select nx_ed.as_user('00000000-0000-0000-0000-0000000000b1'); select public.accept_invitation(repeat('b', 64));

select nx_ed.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.sites (tenant_id, name, slug) values ((select a from e_ids), 'Acme Lawn', 'acme-ed-site');
create temp table e_site as select id from public.sites where slug = 'acme-ed-site';
grant select on e_site to authenticated;
insert into public.pages (tenant_id, site_id, path, title, sections) values
  ((select a from e_ids), (select id from e_site), '', 'Home',
   '[{"id":"hero01","type":"hero","hidden":false,"data":{"variant":"centered","heading":"Hi"}},
     {"id":"faq001","type":"faq","hidden":false,"data":{"heading":"Questions"}}]'),
  ((select a from e_ids), (select id from e_site), 'about', 'About', '[]');
create temp table e_home as select id from public.pages where path = '' and site_id = (select id from e_site);
grant select on e_home to authenticated;
select public.publish_site((select id from e_site));

-- New and existing sites start as 'full': nothing changes for current sites -----------------
select nx_ed.expect((select editing = 'full' from public.sites where id = (select id from e_site)), 'Sites default to full editing');

-- Owner on a full site can still change structure -------------------------------------------
update public.pages set sections = sections || '[{"id":"cta001","type":"cta","hidden":false,"data":{}}]'::jsonb where id = (select id from e_home);
select nx_ed.expect((select jsonb_array_length(sections) = 3 from public.pages where id = (select id from e_home)), 'Owner adds a block on a full site');
update public.pages set sections = sections - 2 where id = (select id from e_home);

-- Owners cannot switch the site to content-only or back ---------------------------------------
select nx_ed.expect_error(format($$select public.admin_set_site_editing(%L, 'content')$$, (select id from e_site)), 'Owner cannot call admin_set_site_editing', 'not authorized');
select nx_ed.expect_error(format($$update public.sites set editing = 'content' where id = %L$$, (select id from e_site)), 'Owner cannot update editing directly');

-- Staff: draft words yes, structure/publish/design/restore no -------------------------------
select nx_ed.as_user('00000000-0000-0000-0000-0000000000a2');
update public.pages set sections = jsonb_set(sections, '{0,data,heading}', '"Staff words"'), title = 'Home page'
  where id = (select id from e_home);
select nx_ed.expect((select sections #>> '{0,data,heading}' = 'Staff words' from public.pages where id = (select id from e_home)), 'Staff edits a heading in the draft');
select nx_ed.expect_error(format($$update public.pages set sections = sections - 1 where id = %L$$, (select id from e_home)), 'Staff cannot remove a block', 'not add, remove');
select nx_ed.expect_error(format($$update public.pages set sections = jsonb_set(sections, '{0,data,variant}', '"split"') where id = %L$$, (select id from e_home)), 'Staff cannot change a layout', 'restyle');
-- The FAQ block was saved without a layout, so it may gain the default one.
update public.pages set sections = jsonb_set(sections, '{1,data,variant}', '"accordion"') where id = (select id from e_home);
select nx_ed.expect((select sections #>> '{1,data,variant}' = 'accordion' from public.pages where id = (select id from e_home)), 'An older block can gain its default layout');
select nx_ed.expect_error(format($$update public.pages set path = 'home2' where id = %L$$, (select id from e_home)), 'Staff cannot change a page address', 'managed by Nexora');
select nx_ed.expect_error(format($$insert into public.pages (tenant_id, site_id, path, title) values (%L, %L, 'x', 'X')$$, (select a from e_ids), (select id from e_site)), 'Staff cannot add pages');
select nx_ed.expect_error(format($$select public.publish_site(%L)$$, (select id from e_site)), 'Staff cannot publish', 'not authorized');
select nx_ed.expect_error(format($$select public.restore_page_version((select published_version_id from public.pages where id = %L))$$, (select id from e_home)), 'Staff cannot restore', 'not authorized');
update public.sites set theme = '{"x":1}' where id = (select id from e_site);
select nx_ed.expect((select theme <> '{"x":1}'::jsonb from public.sites where id = (select id from e_site)), 'Staff cannot change the design');

-- Viewer: nothing --------------------------------------------------------------------------
select nx_ed.as_user('00000000-0000-0000-0000-0000000000a3');
update public.pages set title = 'Viewer' where id = (select id from e_home);
select nx_ed.expect((select title = 'Home page' from public.pages where id = (select id from e_home)), 'Viewer cannot edit pages');

-- Business B cannot touch A's pages ------------------------------------------------------
select nx_ed.as_user('00000000-0000-0000-0000-0000000000b1');
update public.pages set title = 'B was here' where id = (select id from e_home);
select nx_ed.as_user('00000000-0000-0000-0000-0000000000a1');
select nx_ed.expect((select title = 'Home page' from public.pages where id = (select id from e_home)), 'Other business cannot edit pages');

-- Platform admin switches the site to content-only (audited) ---------------------------------
select nx_ed.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_site_editing((select id from e_site), 'content');
select nx_ed.expect((select editing = 'content' from public.sites where id = (select id from e_site)), 'Admin sets content-only');
select nx_ed.expect(exists (select 1 from public.audit_log where action = 'site.editing_changed'), 'Editing change is audited');

-- Owner on a content-only site: exit check (change heading, publish, restore) ---------------
select nx_ed.as_user('00000000-0000-0000-0000-0000000000a1');
update public.pages set sections = jsonb_set(sections, '{0,data,heading}', '"Owner words"'), seo = '{"description":"New"}'
  where id = (select id from e_home);
select nx_ed.expect((select sections #>> '{0,data,heading}' = 'Owner words' from public.pages where id = (select id from e_home)), 'Owner edits words on a content-only site');
select nx_ed.expect_error(format($$update public.pages set sections = sections - 1 where id = %L$$, (select id from e_home)), 'Owner cannot remove a block on a content-only site', 'not add, remove');
select nx_ed.expect_error(format($$update public.pages set sections = jsonb_set(sections, '{1,hidden}', 'true') where id = %L$$, (select id from e_home)), 'Owner cannot hide a block on a content-only site');
select nx_ed.expect_error(format($$update public.pages set sections = jsonb_build_array(sections->1, sections->0) where id = %L$$, (select id from e_home)), 'Owner cannot reorder blocks on a content-only site');
select nx_ed.expect_error(format($$update public.pages set show_in_nav = false where id = %L$$, (select id from e_home)), 'Owner cannot change menu settings on a content-only site');
select nx_ed.expect_error(format($$delete from public.pages where path = 'about' and site_id = %L$$, (select id from e_site)), 'Owner cannot delete a page on a content-only site', 'managed by Nexora');
select nx_ed.expect_error(format($$update public.sites set theme = '{"x":1}' where id = %L$$, (select id from e_site)), 'Owner cannot change the design on a content-only site', 'design');
update public.sites set name = 'Acme Lawn Care' where id = (select id from e_site);
select nx_ed.expect((select name = 'Acme Lawn Care' from public.sites where id = (select id from e_site)), 'Owner can still rename the site');
create temp table e_first on commit drop as select published_version_id as v from public.pages where id = (select id from e_home);
grant select on e_first to authenticated;
select public.publish_site((select id from e_site));
select nx_ed.expect((select content #>> '{sections,0,data,heading}' = 'Owner words' from public.page_versions where id = (select published_version_id from public.pages where id = (select id from e_home))), 'Owner publishes the change');
select public.restore_page_version((select v from e_first));
select nx_ed.expect((select sections #>> '{0,data,heading}' = 'Hi' from public.pages where id = (select id from e_home)), 'Owner restores the previous version');
-- A restored version with a different structure is allowed (it was live before).
select nx_ed.expect((select jsonb_array_length(sections) = 2 from public.pages where id = (select id from e_home)), 'Restore keeps the old block list');
select nx_ed.expect(current_setting('app.restoring_version', true) = 'off', 'Restore flag is cleared');

-- Platform admin keeps full control of a content-only site ----------------------------------
select nx_ed.as_user('00000000-0000-0000-0000-00000000000a');
update public.pages set sections = sections - 1 where id = (select id from e_home);
select nx_ed.expect((select jsonb_array_length(sections) = 1 from public.pages where id = (select id from e_home)), 'Platform admin removes a block on a content-only site');

reset role;
select 'ALL EDITOR CHECKS PASSED' as result;
rollback;
