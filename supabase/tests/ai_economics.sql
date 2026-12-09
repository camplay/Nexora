-- AI economics report (platform admins only) and the daily cost check.
-- Runs inside one transaction and ROLLS BACK. Any failed check raises an exception.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ai_economics.sql

begin;

create schema ae_test;

create function ae_test.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function ae_test.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;

create function ae_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function ae_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;

create function ae_test.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;

grant usage on schema ae_test to authenticated, service_role;
grant execute on all functions in schema ae_test to authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e0', 'admin@ae.test'),
  ('00000000-0000-0000-0000-0000000000e1', 'owner@ae.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-0000000000e0';
insert into public.tenants (id, name, slug) values ('00000000-0000-0000-0000-0000000eeeee', 'Econ A', 'econ-a');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000eeeee', '00000000-0000-0000-0000-0000000000e1', 'owner');
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated, service_role;

-- Starter allowance, then one settled request and one refused request.
select ae_test.as_user('00000000-0000-0000-0000-0000000000e0');
select public.ai_start_period('00000000-0000-0000-0000-0000000eeeee', 'starter', now(), now() + interval '1 month', 'manual', 'manual:econ');
select ae_test.as_user('00000000-0000-0000-0000-0000000000e1');
insert into r select 'a1', public.ai_reserve('00000000-0000-0000-0000-0000000eeeee', 'field_rewrite', 'claude-sonnet-5-5', 1000, 2000);
select ae_test.as_service();
-- 1,500 input x $2 + 200 output x $10 = 5,000 micro-dollars -> 1,500 units.
select public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'a1'), 'succeeded', 'claude-sonnet-5-5', 1500, 200);
select ae_test.as_user('00000000-0000-0000-0000-0000000000e1');
-- Worst case far above the 300-credit allowance: refused and recorded.
insert into r select 'a2', public.ai_reserve('00000000-0000-0000-0000-0000000eeeee', 'field_rewrite', 'claude-sonnet-5-5', 1000, 128000);

-- Only platform admins can run the report or read reconciliations ----------------------
select ae_test.expect_error($$select public.admin_ai_economics(now() - interval '1 day', now() + interval '1 day')$$,
  'Owner cannot read Nexora economics');
select ae_test.eq((select count(*) from public.ai_cost_reconciliations), 0::bigint, 'Owner sees no reconciliations');
select ae_test.expect_error($$select public.ai_record_reconciliation(current_date, 1)$$, 'Owner cannot record a reconciliation');

select ae_test.as_user('00000000-0000-0000-0000-0000000000e0');
select ae_test.expect_error($$select public.admin_ai_economics(now(), now() - interval '1 day')$$, 'Backwards period refused');
select ae_test.expect_error($$select public.admin_ai_economics(now() - interval '2 years', now())$$, 'Period over 400 days refused');
select ae_test.expect_error($$select public.ai_record_reconciliation(current_date, 1)$$, 'Admin cannot record a reconciliation directly');
insert into r select 'e', public.admin_ai_economics(now() - interval '1 day', now() + interval '1 day');
select ae_test.eq((select (v -> 'totals' ->> 'requests')::int from r where k = 'e'), 2, 'two requests');
select ae_test.eq((select (v -> 'totals' ->> 'succeeded')::int from r where k = 'e'), 1, 'one succeeded');
select ae_test.eq((select (v -> 'totals' ->> 'rejected')::int from r where k = 'e'), 1, 'one refused');
select ae_test.eq((select (v -> 'totals' ->> 'customer_cost')::bigint from r where k = 'e'), 5000::bigint, 'provider cost');
select ae_test.eq((select (v -> 'totals' ->> 'credit_units')::bigint from r where k = 'e'), 1500::bigint, 'credits used');
select ae_test.eq((select (v -> 'granted_units' ->> 'allowance')::bigint from r where k = 'e'), 300000::bigint, 'allowance granted');
select ae_test.eq((select jsonb_array_length(v -> 'by_tenant') from r where k = 'e'), 1, 'one business');
select ae_test.eq((select v -> 'by_tenant' -> 0 ->> 'name' from r where k = 'e'), 'Econ A', 'business name');
select ae_test.eq((select v -> 'by_feature' -> 0 ->> 'feature' from r where k = 'e'), 'field_rewrite', 'feature row');
select ae_test.eq((select jsonb_array_length(v -> 'top_requests') from r where k = 'e'), 1, 'one costed request');
select ae_test.eq((select v -> 'reasons' -> 0 ->> 'reason' from r where k = 'e'), 'insufficient_credits', 'refusal reason');
select ae_test.eq((select jsonb_array_length(v -> 'daily') from r where k = 'e'), 1, 'one day');
select ae_test.eq((select jsonb_array_length(v -> 'near_limit') from r where k = 'e'), 0, 'not near the limit');

-- Daily reconciliation, recorded by the nightly job ----------------------------------------
select ae_test.as_service();
select ae_test.eq((public.ai_record_reconciliation((now() at time zone 'UTC')::date, 5200) ->> 'recorded')::bigint, 5000::bigint, 'recorded cost');
select public.ai_record_reconciliation((now() at time zone 'UTC')::date, 5100);
select ae_test.expect_error($$select public.ai_record_reconciliation(current_date, -1)$$, 'negative amount refused');
select ae_test.as_user('00000000-0000-0000-0000-0000000000e0');
select ae_test.eq((select difference_micro_usd from public.ai_cost_reconciliations), 100::bigint, 'difference updated, one row per day');
insert into r select 'e2', public.admin_ai_economics(now() - interval '1 day', now() + interval '1 day');
select ae_test.eq((select (v -> 'reconciliation' -> 0 ->> 'difference')::bigint from r where k = 'e2'), 100::bigint, 'report shows the check');

select ae_test.as_postgres();
select 'ALL AI ECONOMICS CHECKS PASSED';
rollback;
