-- Demo business: load, reset and remove from the platform admin panel.
-- Runs inside one transaction and ROLLS BACK. Any failed check raises an exception.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/demo.sql

begin;

create schema demo_test;
create function demo_test.as_user(u uuid, aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function demo_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
create function demo_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;
create function demo_test.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;
grant usage on schema demo_test to authenticated;
grant execute on all functions in schema demo_test to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'admin@demo.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'owner@demo.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-0000000000d1';
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000d1', 'verified');
insert into public.tenants (id, name, slug) values ('00000000-0000-0000-0000-00000000de01', 'Real Business', 'real-business');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000de01', '00000000-0000-0000-0000-0000000000d2', 'owner');
insert into public.contacts (tenant_id, name) values ('00000000-0000-0000-0000-00000000de01', 'Real Customer');

-- A small payload with one of each kind of row the demo uses.
create temp table payload as select jsonb_build_object(
  'tenant', jsonb_build_object('name', 'Demo Co', 'slug', 'demo-co', 'industry', 'HVAC', 'timezone', 'America/Boise'),
  'profile', jsonb_build_object('phone', '+12085550100', 'city', 'Boise', 'service_area', jsonb_build_array('Boise')),
  'site', jsonb_build_object('id', '00000000-0000-0000-0000-00000000d501', 'name', 'Demo Co', 'slug', 'demo-co-site'),
  'pages', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-00000000d511', 'path', '', 'title', 'Home', 'noindex', true)),
  'services', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-00000000d521', 'name', 'Tune-up', 'duration_min', 60)),
  'contacts', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-00000000d531', 'name', 'Sample Person',
    'phone', '+12085550101', 'created_at', now() - interval '10 days')),
  'leads', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-00000000d541', 'contact_id', '00000000-0000-0000-0000-00000000d531',
    'stage_id', '@stage:Won', 'title', 'Big job', 'value_cents', 50000, 'assigned_to', '@me',
    'created_at', now() - interval '10 days', 'updated_at', now() - interval '2 days', 'closed_at', now() - interval '2 days')),
  'appointments', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-00000000d551', 'contact_id', '00000000-0000-0000-0000-00000000d531',
    'lead_id', '00000000-0000-0000-0000-00000000d541', 'service_id', '00000000-0000-0000-0000-00000000d521',
    'starts_at', now() + interval '2 days', 'status', 'scheduled', 'created_at', now() - interval '3 days')),
  'conversations', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-00000000d561', 'phone', '+12085550101',
    'contact_id', '00000000-0000-0000-0000-00000000d531', 'created_at', now() - interval '3 days')),
  'messages', jsonb_build_array(jsonb_build_object('conversation_id', '00000000-0000-0000-0000-00000000d561', 'direction', 'inbound',
    'kind', 'inbound', 'body', 'Hello', 'status', 'received', 'created_at', now() - interval '3 days')),
  'automations', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-00000000d571', 'name', 'Move booked',
    'trigger', 'appointment_booked', 'enabled', true, 'created_at', now() - interval '20 days',
    'steps', jsonb_build_array(jsonb_build_object('type', 'stage', 'stage_id', '@stage:Booked')))),
  'insights', jsonb_build_object('days', 7, 'title', 'Insights', 'body', jsonb_build_object('headline', 'Fine', 'cards', '[]'::jsonb))
) as p;
grant select on payload to authenticated;

-- Only a platform admin signed in with two-step may load or remove it.
select demo_test.as_user('00000000-0000-0000-0000-0000000000d2');
select demo_test.expect_error($$select public.admin_demo_load((select p from payload))$$, 'business owner loads demo');
select demo_test.expect_error($$select public.admin_demo_remove()$$, 'business owner removes demo');
select demo_test.as_user('00000000-0000-0000-0000-0000000000d1', 'aal1');
select demo_test.expect_error($$select public.admin_demo_load((select p from payload))$$, 'admin without two-step loads demo');
select demo_test.expect_error($$update public.tenants set is_demo = true where slug = 'real-business'$$, 'flag a real business as demo');

-- Load.
select demo_test.as_user('00000000-0000-0000-0000-0000000000d1');
create temp table r (k text primary key, v uuid);
grant all on r to authenticated;
insert into r values ('first', public.admin_demo_load((select p from payload)));
select demo_test.as_postgres();
select demo_test.eq((select is_demo from public.tenants where id = (select v from r where k = 'first')), true, 'demo flag set');
select demo_test.eq((select role::text from public.tenant_members where tenant_id = (select v from r where k = 'first')
  and user_id = '00000000-0000-0000-0000-0000000000d1'), 'owner', 'admin is the demo owner');
select demo_test.eq((select status::text from public.sites where id = '00000000-0000-0000-0000-00000000d501'), 'live', 'site published');
select demo_test.eq((select s.name from public.leads l join public.pipeline_stages s on s.id = l.stage_id
  where l.id = '00000000-0000-0000-0000-00000000d541'), 'Won', 'stage placeholder filled');
select demo_test.eq((select assigned_to from public.leads where id = '00000000-0000-0000-0000-00000000d541'),
  '00000000-0000-0000-0000-0000000000d1'::uuid, '@me placeholder filled');
select demo_test.eq((select closed_at::date from public.leads where id = '00000000-0000-0000-0000-00000000d541'),
  (now() - interval '2 days')::date, 'closed date kept');
select demo_test.eq((select updated_at::date from public.leads where id = '00000000-0000-0000-0000-00000000d541'),
  (now() - interval '2 days')::date, 'updated date kept');
select demo_test.eq((select created_at::date from public.activities where lead_id = '00000000-0000-0000-0000-00000000d541' and type = 'created'),
  (now() - interval '10 days')::date, 'created entry backdated');
select demo_test.eq((select count(*) from public.automation_runs where tenant_id = (select v from r where k = 'first'))::int, 0,
  'seeding starts no automation runs');
select demo_test.eq((select last_message_preview from public.conversations where id = '00000000-0000-0000-0000-00000000d561'), 'Hello', 'inbox preview');
select demo_test.eq((select count(*) from public.ai_reports where tenant_id = (select v from r where k = 'first'))::int, 1, 'insights saved');
select demo_test.eq(current_setting('app.demo_seeding', true), 'off', 'seeding flag cleared');

-- Reset: the old demo goes, a fresh one replaces it, and the real business is untouched.
select demo_test.as_user('00000000-0000-0000-0000-0000000000d1');
insert into r values ('second', public.admin_demo_load((select p from payload)));
select demo_test.as_postgres();
select demo_test.eq((select count(*) from public.tenants where is_demo)::int, 1, 'one demo business');
select demo_test.eq((select count(*) from public.tenants where id = (select v from r where k = 'first'))::int, 0, 'old demo removed');
select demo_test.eq((select count(*) from public.contacts where tenant_id = '00000000-0000-0000-0000-00000000de01')::int, 1, 'real data kept');

-- A real business's address can't be taken over.
update payload set p = jsonb_set(p, '{tenant,slug}', '"real-business"');
select demo_test.as_user('00000000-0000-0000-0000-0000000000d1');
select demo_test.expect_error($$select public.admin_demo_load((select p from payload))$$, 'demo takes a real business address');

-- Remove.
select demo_test.eq(public.admin_demo_remove(), true, 'remove');
select demo_test.eq(public.admin_demo_remove(), false, 'remove again is a no-op');
select demo_test.as_postgres();
select demo_test.eq((select count(*) from public.tenants where is_demo)::int, 0, 'no demo left');
select demo_test.eq((select count(*) from public.sites where id = '00000000-0000-0000-0000-00000000d501')::int, 0, 'demo site gone');
select demo_test.eq((select count(*) from public.tenants where id = '00000000-0000-0000-0000-00000000de01')::int, 1, 'real business kept');
select demo_test.eq((select count(*) from public.audit_log where action in ('demo.loaded', 'demo.reset', 'demo.removed'))::int, 3, 'audited');

select 'demo PASSED';
rollback;
