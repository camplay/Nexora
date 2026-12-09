-- Business metrics, saved AI reports and the weekly insights list.
-- Runs inside one transaction and ROLLS BACK. Any failed check raises an exception.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ai_insights.sql

begin;

create schema ai_test;

create function ai_test.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function ai_test.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;
create function ai_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
create function ai_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;
create function ai_test.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;
grant usage on schema ai_test to authenticated, service_role;
grant execute on all functions in schema ai_test to authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'owner@in.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'staff@in.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'other@in.test');
insert into public.tenants (id, name, slug) values
  ('00000000-0000-0000-0000-0000000cc001', 'Insight A', 'insight-a'),
  ('00000000-0000-0000-0000-0000000cc002', 'Insight B', 'insight-b');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-0000000000c2', 'staff'),
  ('00000000-0000-0000-0000-0000000cc002', '00000000-0000-0000-0000-0000000000c3', 'owner');
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated, service_role;

-- Fixtures: three new leads (two from the website), one won, a text reply within the hour,
-- a logged call the next day, appointments and tasks.
insert into public.contacts (id, tenant_id, name) values
  ('00000000-0000-0000-0000-00000c0c0001', '00000000-0000-0000-0000-0000000cc001', 'Pat'),
  ('00000000-0000-0000-0000-00000c0c0002', '00000000-0000-0000-0000-0000000cc001', 'Lee'),
  ('00000000-0000-0000-0000-00000c0c0003', '00000000-0000-0000-0000-0000000cc001', 'Kim');
create temp table st as
  select p.id pipeline, (select id from public.pipeline_stages where pipeline_id = p.id and kind = 'open' order by position limit 1) open_stage,
         (select id from public.pipeline_stages where pipeline_id = p.id and kind = 'won' limit 1) won_stage
  from public.pipelines p where p.tenant_id = '00000000-0000-0000-0000-0000000cc001' limit 1;
insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title, source, service, value_cents, created_at)
select '00000000-0000-0000-0000-0000000cc001', c, st.pipeline, st.open_stage, t, s, sv, v, now() - interval '2 days'
from st, (values ('00000000-0000-0000-0000-00000c0c0001'::uuid, 'Mowing', 'website', 'Lawn mowing', 5000),
                 ('00000000-0000-0000-0000-00000c0c0002'::uuid, 'Cleanup', 'website', 'Lawn mowing', null),
                 ('00000000-0000-0000-0000-00000c0c0003'::uuid, 'Aeration', 'phone', 'Aeration', null)) v(c, t, s, sv, v);
update public.leads set stage_id = (select won_stage from st) where title = 'Mowing';
insert into public.conversations (id, tenant_id, phone, contact_id) values
  ('00000000-0000-0000-0000-00000c0c0101', '00000000-0000-0000-0000-0000000cc001', '+12085550101', '00000000-0000-0000-0000-00000c0c0001');
insert into public.messages (tenant_id, conversation_id, direction, kind, body, status, created_at) values
  ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-00000c0c0101', 'outbound', 'manual', 'Hi Pat', 'sent', now() - interval '2 days' + interval '20 minutes'),
  ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-00000c0c0101', 'inbound', 'inbound', 'Thanks', 'received', now() - interval '2 days' + interval '30 minutes');
insert into public.activities (tenant_id, contact_id, type, body, actor_id, created_at) values
  ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-00000c0c0002', 'call', 'Left a voicemail', '00000000-0000-0000-0000-0000000000c2', now() - interval '1 day');
-- The actor is stamped from the signed-in user on insert; set it as that staff member.
update public.activities set actor_id = '00000000-0000-0000-0000-0000000000c2' where type = 'call';
insert into public.appointments (tenant_id, contact_id, service_name, starts_at, ends_at, status, source) values
  ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-00000c0c0001', 'Lawn mowing', now() - interval '1 day', now() - interval '23 hours', 'completed', 'website'),
  ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-00000c0c0002', 'Lawn mowing', now() - interval '20 hours', now() - interval '19 hours', 'no_show', 'manual');
insert into public.tasks (tenant_id, title, due_at) values
  ('00000000-0000-0000-0000-0000000cc001', 'Call back', now() - interval '1 hour'),
  ('00000000-0000-0000-0000-0000000cc001', 'Send estimate', now() + interval '1 day');

-- Who may read the numbers --------------------------------------------------------------
select ai_test.as_user('00000000-0000-0000-0000-0000000000c2');
select ai_test.expect_error($$select public.business_metrics('00000000-0000-0000-0000-0000000cc001', now() - interval '7 days', now())$$, 'Staff cannot read business metrics');
select ai_test.as_user('00000000-0000-0000-0000-0000000000c3');
select ai_test.expect_error($$select public.business_metrics('00000000-0000-0000-0000-0000000cc001', now() - interval '7 days', now())$$, 'Another business cannot read metrics');
select ai_test.as_user('00000000-0000-0000-0000-0000000000c1');
select ai_test.expect_error($$select public.business_metrics('00000000-0000-0000-0000-0000000cc001', now(), now() - interval '7 days')$$, 'Backwards period refused');
insert into r select 'm', public.business_metrics('00000000-0000-0000-0000-0000000cc001', now() - interval '7 days', now() + interval '1 minute');

select ai_test.eq((select (v -> 'leads' ->> 'new')::int from r where k = 'm'), 3, 'three new leads');
select ai_test.eq((select (v -> 'leads' -> 'by_source' ->> 'website')::int from r where k = 'm'), 2, 'two from the website');
select ai_test.eq((select v -> 'leads' -> 'top_services' -> 0 ->> 'service' from r where k = 'm'), 'Lawn mowing', 'top service');
select ai_test.eq((select (v -> 'leads' ->> 'won')::int from r where k = 'm'), 1, 'one won');
select ai_test.eq((select (v -> 'leads' ->> 'won_value_cents')::int from r where k = 'm'), 5000, 'won value');
select ai_test.eq((select (v -> 'leads' ->> 'open_now')::int from r where k = 'm'), 2, 'two still open');
select ai_test.eq((select (v -> 'response' ->> 'reached')::int from r where k = 'm'), 2, 'two leads contacted');
select ai_test.eq((select (v -> 'response' ->> 'not_reached')::int from r where k = 'm'), 1, 'one not contacted');
select ai_test.eq((select (v -> 'response' ->> 'within_1h')::int from r where k = 'm'), 1, 'one within the hour');
select ai_test.eq((select (v -> 'appointments' ->> 'booked_online')::int from r where k = 'm'), 1, 'one booked online');
select ai_test.eq((select (v -> 'appointments' ->> 'no_show')::int from r where k = 'm'), 1, 'one no-show');
select ai_test.eq((select (v -> 'texts' ->> 'received')::int from r where k = 'm'), 1, 'one text received');
select ai_test.eq((select (v -> 'tasks' ->> 'overdue_now')::int from r where k = 'm'), 1, 'one overdue task');
select ai_test.eq((select (v ->> 'new_contacts')::int from r where k = 'm'), 3, 'three new contacts');

-- Saving reports ----------------------------------------------------------------------------
select ai_test.as_postgres();
insert into public.ai_usage (id, tenant_id, feature, model, input_tokens, output_tokens, status) values
  ('00000000-0000-0000-0000-00000c0ca001', '00000000-0000-0000-0000-0000000cc001', 'insights', 'claude-sonnet-5-5', 100, 100, 'succeeded'),
  ('00000000-0000-0000-0000-00000c0ca002', '00000000-0000-0000-0000-0000000cc001', 'report', 'claude-sonnet-5-5', 100, 100, 'failed'),
  ('00000000-0000-0000-0000-00000c0ca003', '00000000-0000-0000-0000-0000000cc001', 'insights', 'claude-sonnet-5-5', 100, 100, 'succeeded');

select ai_test.as_user('00000000-0000-0000-0000-0000000000c2');
select ai_test.expect_error($$select public.ai_save_report('00000000-0000-0000-0000-0000000cc001', 'insights', now() - interval '7 days', now(), 'x', '{}', '{}', '00000000-0000-0000-0000-00000c0ca001')$$,
  'Staff cannot save reports');
select ai_test.as_user('00000000-0000-0000-0000-0000000000c1');
select ai_test.expect_error($$select public.ai_save_report('00000000-0000-0000-0000-0000000cc001', 'report', now() - interval '7 days', now(), 'x', '{}', '{}', '00000000-0000-0000-0000-00000c0ca002')$$,
  'A failed request cannot be saved as a report');
select ai_test.expect_error($$select public.ai_save_report('00000000-0000-0000-0000-0000000cc001', 'insights', now() - interval '7 days', now(), 'x', '{}', '{}', '00000000-0000-0000-0000-00000c0ca001', 'weekly')$$,
  'Owners cannot pose as the weekly run');
select public.ai_save_report('00000000-0000-0000-0000-0000000cc001', 'insights', now() - interval '7 days', now(), 'This week', '{"cards":[]}', '{}', '00000000-0000-0000-0000-00000c0ca001');
select ai_test.expect_error($$select public.ai_save_report('00000000-0000-0000-0000-0000000cc001', 'insights', now() - interval '7 days', now(), 'x', '{}', '{}', '00000000-0000-0000-0000-00000c0ca001')$$,
  'One report per AI request');
select ai_test.eq((select count(*) from public.ai_reports), 1::bigint, 'Owner sees the report');
select ai_test.as_user('00000000-0000-0000-0000-0000000000c2');
select ai_test.eq((select count(*) from public.ai_reports), 0::bigint, 'Staff do not see reports');
select ai_test.expect_error($$insert into public.ai_reports (tenant_id, kind, period_from, period_to, title, body, metrics, trigger)
  values ('00000000-0000-0000-0000-0000000cc001', 'report', now() - interval '1 day', now(), 'x', '{}', '{}', 'user')$$, 'No direct writes');
select ai_test.as_user('00000000-0000-0000-0000-0000000000c3');
select ai_test.eq((select count(*) from public.ai_reports), 0::bigint, 'Another business does not see reports');

-- Weekly run ---------------------------------------------------------------------------------
select ai_test.as_service();
select ai_test.eq((select count(*) from public.ai_weekly_insight_tenants()), 0::bigint, 'weekly insights off by default');
select ai_test.as_user('00000000-0000-0000-0000-0000000000c1');
select public.ai_set_background('00000000-0000-0000-0000-0000000cc001', 'insights', true);
select ai_test.expect_error($$select public.ai_set_background('00000000-0000-0000-0000-0000000cc001', 'report', true)$$, 'reports never run on their own');
select ai_test.expect_error($$select * from public.ai_weekly_insight_tenants()$$, 'only the job lists weekly businesses');
select ai_test.as_service();
select ai_test.eq((select count(*) from public.ai_weekly_insight_tenants()), 1::bigint, 'weekly insights listed once on');
select public.ai_save_report('00000000-0000-0000-0000-0000000cc001', 'insights', '2026-12-01', '2026-12-08', 'Week of Dec 1', '{}', '{}', '00000000-0000-0000-0000-00000c0ca003', 'weekly');
select ai_test.as_postgres();
select ai_test.eq((select count(*) from public.ai_reports where trigger = 'weekly' and created_by is null), 1::bigint, 'weekly report saved without a person');

select ai_test.as_user('00000000-0000-0000-0000-0000000000c1');
delete from public.ai_reports;
select ai_test.as_postgres();
select ai_test.eq((select count(*) from public.ai_reports), 0::bigint, 'Admins can delete reports');

select 'ALL AI INSIGHT CHECKS PASSED';
rollback;
