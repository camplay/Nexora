-- Custom fields, their values and notes for AI.
-- Runs inside one transaction and ROLLS BACK. Any failed check raises an exception.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/custom_fields.sql

begin;

create schema cf_test;

create function cf_test.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function cf_test.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;
create function cf_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
create function cf_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;
create function cf_test.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;
grant usage on schema cf_test to authenticated, service_role;
grant execute on all functions in schema cf_test to authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner@cf.test'),
  ('00000000-0000-0000-0000-0000000000f2', 'staff@cf.test'),
  ('00000000-0000-0000-0000-0000000000f3', 'other@cf.test');
insert into public.tenants (id, name, slug) values
  ('00000000-0000-0000-0000-0000000ff001', 'Fields A', 'fields-a'),
  ('00000000-0000-0000-0000-0000000ff002', 'Fields B', 'fields-b');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000ff001', '00000000-0000-0000-0000-0000000000f1', 'owner'),
  ('00000000-0000-0000-0000-0000000ff001', '00000000-0000-0000-0000-0000000000f2', 'staff'),
  ('00000000-0000-0000-0000-0000000ff002', '00000000-0000-0000-0000-0000000000f3', 'owner');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f4', 'viewer@cf.test');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000ff001', '00000000-0000-0000-0000-0000000000f4', 'viewer');
insert into public.business_profiles (tenant_id, legal_name) values ('00000000-0000-0000-0000-0000000ff001', 'Fields A');
insert into public.contacts (id, tenant_id, name) values
  ('00000000-0000-0000-0000-00000f0f0001', '00000000-0000-0000-0000-0000000ff001', 'Pat');

-- Fields: admins add, everyone reads ---------------------------------------------------------
-- (A known id, set as postgres; the app can't choose ids.)
insert into public.custom_fields (id, tenant_id, entity, label, kind) values
  ('00000000-0000-0000-0000-00000f0fa001', '00000000-0000-0000-0000-0000000ff001', 'contact', 'Gate code', 'text');
select cf_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into public.custom_fields (tenant_id, entity, label, kind, options) values
  ('00000000-0000-0000-0000-0000000ff001', 'contact', 'Lot size', 'choice', '{Small,Large}');
select cf_test.expect_error($$insert into public.custom_fields (tenant_id, entity, label, kind, options)
  values ('00000000-0000-0000-0000-0000000ff001', 'contact', 'Bad', 'choice', '{Only}')$$, 'a choice needs two options');
select cf_test.expect_error($$insert into public.custom_fields (tenant_id, entity, label, kind, options)
  values ('00000000-0000-0000-0000-0000000ff001', 'contact', 'Bad', 'text', '{a,b}')$$, 'only choices have options');
select cf_test.expect_error($$insert into public.custom_fields (tenant_id, entity, label, kind)
  values ('00000000-0000-0000-0000-0000000ff001', 'contact', 'Gate code', 'text')$$, 'names are unique');
select cf_test.expect_error($$insert into public.custom_fields (tenant_id, entity, label, kind)
  values ('00000000-0000-0000-0000-0000000ff002', 'contact', 'Sneaky', 'text')$$, 'cannot add fields to another business');
insert into public.custom_fields (tenant_id, entity, label, kind)
  select '00000000-0000-0000-0000-0000000ff001', 'lead', 'Lead field ' || g, 'text' from generate_series(1, 30) g;
select cf_test.expect_error($$insert into public.custom_fields (tenant_id, entity, label, kind)
  values ('00000000-0000-0000-0000-0000000ff001', 'lead', 'One too many', 'text')$$, 'at most 30 per kind of record');

select cf_test.as_user('00000000-0000-0000-0000-0000000000f2');
select cf_test.eq((select count(*) from public.custom_fields where entity = 'contact'), 2::bigint, 'staff read fields');
select cf_test.expect_error($$insert into public.custom_fields (tenant_id, entity, label, kind)
  values ('00000000-0000-0000-0000-0000000ff001', 'contact', 'Staff field', 'text')$$, 'staff cannot add fields');
delete from public.custom_fields;
select cf_test.as_user('00000000-0000-0000-0000-0000000000f3');
select cf_test.eq((select count(*) from public.custom_fields), 0::bigint, 'another business sees none');

-- Values: staff fill in, shape is checked --------------------------------------------------------
select cf_test.as_user('00000000-0000-0000-0000-0000000000f2');
select cf_test.eq((select count(*) from public.custom_fields), 32::bigint, 'staff cannot delete fields');
update public.contacts set custom = '{"00000000-0000-0000-0000-00000f0fa001": "1234"}' where id = '00000000-0000-0000-0000-00000f0f0001';
select cf_test.eq((select custom ->> '00000000-0000-0000-0000-00000f0fa001' from public.contacts), '1234', 'staff fill in values');
select cf_test.expect_error($$update public.contacts set custom = '{"not-a-field": "x"}'$$, 'keys must be field ids');
select cf_test.expect_error($$update public.contacts set custom = '{"00000000-0000-0000-0000-00000f0fa001": {"x": 1}}'$$, 'values must be plain');
select cf_test.expect_error($$update public.contacts set custom = jsonb_build_object('00000000-0000-0000-0000-00000f0fa001', repeat('x', 501))$$, 'values are capped');
select cf_test.as_user('00000000-0000-0000-0000-0000000000f4');
update public.contacts set custom = '{}';
select cf_test.as_postgres();
select cf_test.eq((select custom ->> '00000000-0000-0000-0000-00000f0fa001' from public.contacts where id = '00000000-0000-0000-0000-00000f0f0001'), '1234', 'viewers cannot change values');

-- Notes for AI: admins only ------------------------------------------------------------------------
select cf_test.as_user('00000000-0000-0000-0000-0000000000f2');
update public.business_profiles set ai_notes = 'staff note' where tenant_id = '00000000-0000-0000-0000-0000000ff001';
select cf_test.as_user('00000000-0000-0000-0000-0000000000f1');
select cf_test.eq((select ai_notes from public.business_profiles where tenant_id = '00000000-0000-0000-0000-0000000ff001'), null::text, 'staff cannot write AI notes');
update public.business_profiles set ai_notes = 'No same-day jobs.' where tenant_id = '00000000-0000-0000-0000-0000000ff001';
select cf_test.eq((select ai_notes from public.business_profiles where tenant_id = '00000000-0000-0000-0000-0000000ff001'), 'No same-day jobs.', 'admins write AI notes');
select cf_test.expect_error($$update public.business_profiles set ai_notes = repeat('x', 2001) where tenant_id = '00000000-0000-0000-0000-0000000ff001'$$, 'AI notes are capped');
delete from public.custom_fields where label = 'Gate code';
select cf_test.eq((select count(*) from public.custom_fields where entity = 'contact'), 1::bigint, 'admins remove fields');

select 'ALL CUSTOM FIELD CHECKS PASSED';
rollback;
