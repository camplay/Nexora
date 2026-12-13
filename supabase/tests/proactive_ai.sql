-- Proactive AI: signal dismissals, the new action types and morning briefings.
-- Runs inside one transaction and ROLLS BACK. Any failed check raises an exception.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/proactive_ai.sql

begin;

create schema pa_test;

create function pa_test.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pa_test.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;
create function pa_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pa_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;
create function pa_test.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;
grant usage on schema pa_test to authenticated, service_role;
grant execute on all functions in schema pa_test to authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'owner@pa.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'staff@pa.test'),
  ('00000000-0000-0000-0000-0000000000e3', 'other@pa.test');
insert into public.tenants (id, name, slug) values
  ('00000000-0000-0000-0000-0000000ee001', 'Proactive A', 'proactive-a'),
  ('00000000-0000-0000-0000-0000000ee002', 'Proactive B', 'proactive-b');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000ee001', '00000000-0000-0000-0000-0000000000e1', 'owner'),
  ('00000000-0000-0000-0000-0000000ee001', '00000000-0000-0000-0000-0000000000e2', 'staff'),
  ('00000000-0000-0000-0000-0000000ee002', '00000000-0000-0000-0000-0000000000e3', 'owner');

-- Signal dismissals -------------------------------------------------------------------------
select pa_test.as_user('00000000-0000-0000-0000-0000000000e2');
insert into public.signal_dismissals (tenant_id, signal_key, until)
  values ('00000000-0000-0000-0000-0000000ee001', 'uncontacted_lead:00000000-0000-0000-0000-000000000001', current_date);
select pa_test.eq((select user_id from public.signal_dismissals), '00000000-0000-0000-0000-0000000000e2'::uuid, 'dismissal stamped with the person');
insert into public.signal_dismissals (tenant_id, signal_key, until)
  values ('00000000-0000-0000-0000-0000000ee001', 'uncontacted_lead:00000000-0000-0000-0000-000000000001', current_date + 1)
  on conflict (tenant_id, user_id, signal_key) do update set until = excluded.until;
select pa_test.eq((select until from public.signal_dismissals), current_date + 1, 'dismissal updated in place');
select pa_test.expect_error($$insert into public.signal_dismissals (tenant_id, signal_key, until)
  values ('00000000-0000-0000-0000-0000000ee001', 'bad key', current_date)$$, 'signal keys are checked');
select pa_test.expect_error($$insert into public.signal_dismissals (tenant_id, user_id, signal_key, until)
  values ('00000000-0000-0000-0000-0000000ee001', '00000000-0000-0000-0000-0000000000e1', 'leads_down:2026-12-12', current_date)$$,
  'cannot dismiss for someone else');
select pa_test.expect_error($$insert into public.signal_dismissals (tenant_id, signal_key, until)
  values ('00000000-0000-0000-0000-0000000ee002', 'leads_down:2026-12-12', current_date)$$, 'cannot write into another business');
select pa_test.as_user('00000000-0000-0000-0000-0000000000e1');
select pa_test.eq((select count(*) from public.signal_dismissals), 0::bigint, 'owner does not see staff dismissals');
update public.signal_dismissals set until = current_date + 30;
delete from public.signal_dismissals;
select pa_test.as_user('00000000-0000-0000-0000-0000000000e2');
select pa_test.eq((select until from public.signal_dismissals), current_date + 1, 'others cannot change or delete them');
delete from public.signal_dismissals;
select pa_test.eq((select count(*) from public.signal_dismissals), 0::bigint, 'person can clear their own');

-- New action types ----------------------------------------------------------------------------
select pa_test.as_postgres();
select pa_test.eq((select available and max_mode = 'approval' from public.ai_action_types where key = 'appointment.book'), true,
  'booking available, approval at most');
select pa_test.eq((select max_mode || '/' || approver_role from public.ai_action_types where key = 'automation.draft'), 'approval/admin',
  'automation drafts need an admin');

-- Morning briefing -----------------------------------------------------------------------------
insert into public.ai_usage (id, tenant_id, feature, model, input_tokens, output_tokens, status) values
  ('00000000-0000-0000-0000-00000e0ea001', '00000000-0000-0000-0000-0000000ee001', 'briefing', 'claude-haiku-5-5', 100, 100, 'succeeded'),
  ('00000000-0000-0000-0000-00000e0ea002', '00000000-0000-0000-0000-0000000ee001', 'briefing', 'claude-haiku-5-5', 100, 100, 'succeeded'),
  ('00000000-0000-0000-0000-00000e0ea003', '00000000-0000-0000-0000-0000000ee001', 'insights', 'claude-haiku-5-5', 100, 100, 'succeeded');
select pa_test.as_service();
select pa_test.eq((select count(*) from public.ai_briefing_tenants()), 0::bigint, 'briefing off by default');
select pa_test.as_user('00000000-0000-0000-0000-0000000000e2');
select pa_test.expect_error($$select public.ai_set_background('00000000-0000-0000-0000-0000000ee001', 'briefing', true)$$, 'staff cannot switch it on');
select pa_test.expect_error($$select * from public.ai_briefing_tenants()$$, 'only the job lists briefing businesses');
select pa_test.as_user('00000000-0000-0000-0000-0000000000e1');
select public.ai_set_background('00000000-0000-0000-0000-0000000ee001', 'briefing', true);
select pa_test.expect_error($$select public.ai_save_report('00000000-0000-0000-0000-0000000ee001', 'briefing', '2026-12-12 07:00+00', '2026-12-13 07:00+00', 'x', '{}', '{}', '00000000-0000-0000-0000-00000e0ea001', 'daily')$$,
  'owners cannot pose as the daily run');
select pa_test.as_service();
select pa_test.eq((select count(*) from public.ai_briefing_tenants()), 1::bigint, 'listed once on');
select pa_test.expect_error($$select public.ai_save_report('00000000-0000-0000-0000-0000000ee001', 'briefing', '2026-12-12 07:00+00', '2026-12-13 07:00+00', 'x', '{}', '{}', '00000000-0000-0000-0000-00000e0ea003', 'daily')$$,
  'a briefing needs a briefing request');
select pa_test.expect_error($$select public.ai_save_report('00000000-0000-0000-0000-0000000ee001', 'insights', '2026-12-12 07:00+00', '2026-12-13 07:00+00', 'x', '{}', '{}', '00000000-0000-0000-0000-00000e0ea003', 'daily')$$,
  'only briefings run daily');
select public.ai_save_report('00000000-0000-0000-0000-0000000ee001', 'briefing', '2026-12-12 07:00+00', '2026-12-13 07:00+00', 'Briefing', '{"headline":"Quiet day","points":[]}', '{}', '00000000-0000-0000-0000-00000e0ea001', 'daily');
select pa_test.eq((select public.ai_save_report('00000000-0000-0000-0000-0000000ee001', 'briefing', '2026-12-12 07:00+00', '2026-12-13 07:00+00', 'Again', '{}', '{}', '00000000-0000-0000-0000-00000e0ea002', 'daily')),
  null::uuid, 'one briefing per business and day');
select pa_test.as_user('00000000-0000-0000-0000-0000000000e1');
select pa_test.eq((select count(*) from public.ai_reports where kind = 'briefing'), 1::bigint, 'owner sees the briefing');
select pa_test.as_user('00000000-0000-0000-0000-0000000000e2');
select pa_test.eq((select count(*) from public.ai_reports), 0::bigint, 'staff do not see it');
select pa_test.as_user('00000000-0000-0000-0000-0000000000e3');
select pa_test.eq((select count(*) from public.ai_reports), 0::bigint, 'another business does not see it');

select 'ALL PROACTIVE AI CHECKS PASSED';
rollback;
