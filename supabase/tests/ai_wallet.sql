-- AI credits: reservations, settlement, allowance periods, credit lots and switches.
-- Runs inside one transaction and ROLLS BACK, so it is safe against any database with the
-- migrations applied. Any failed check raises an exception.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ai_wallet.sql

begin;

create schema aw_test;

create function aw_test.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function aw_test.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;

create function aw_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function aw_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;

create function aw_test.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;

-- Ledger totals must always equal the balances they explain.
create function aw_test.ledger_matches(t uuid, label text) returns void language plpgsql as $$
declare w public.ai_wallets;
begin
  select * into w from public.ai_wallets where tenant_id = t;
  perform aw_test.eq((select coalesce(sum(units), 0) from public.ai_credit_ledger where tenant_id = t and bucket = 'allowance')::bigint,
    w.allowance_units, label || ': allowance ledger');
  perform aw_test.eq((select coalesce(sum(units), 0) from public.ai_credit_ledger where tenant_id = t and bucket = 'lot')::bigint,
    (select coalesce(sum(units_left), 0) from public.ai_credit_lots where tenant_id = t)::bigint, label || ': lots ledger');
  perform aw_test.eq((select coalesce(sum(units), 0) from public.ai_credit_ledger where tenant_id = t and bucket = 'held')::bigint,
    w.held_units, label || ': held ledger');
end $$;

grant usage on schema aw_test to authenticated, service_role;
grant execute on all functions in schema aw_test to authenticated, service_role;

-- Fixtures ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f0', 'admin@aw.test'),
  ('00000000-0000-0000-0000-0000000000f1', 'owner@aw.test'),
  ('00000000-0000-0000-0000-0000000000f2', 'admin2@aw.test'),
  ('00000000-0000-0000-0000-0000000000f3', 'owner-c@aw.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-0000000000f0';
insert into public.tenants (id, name, slug) values
  ('00000000-0000-0000-0000-00000000aaaa', 'Wallet A', 'wallet-a'),
  ('00000000-0000-0000-0000-00000000cccc', 'Wallet C', 'wallet-c');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000aaaa', '00000000-0000-0000-0000-0000000000f1', 'owner'),
  ('00000000-0000-0000-0000-00000000aaaa', '00000000-0000-0000-0000-0000000000f2', 'admin'),
  ('00000000-0000-0000-0000-00000000cccc', '00000000-0000-0000-0000-0000000000f3', 'owner');
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated, service_role;

-- New businesses get a wallet and settings, with nothing to spend ----------------------
select aw_test.eq((select count(*) from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000aaaa'), 1::bigint, 'wallet created');
select aw_test.eq((select allowance_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000aaaa'), 0::bigint, 'starts empty');

-- Allowance period, granted by hand by a platform admin ------------------------------------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f0');
select public.ai_start_period('00000000-0000-0000-0000-00000000aaaa', 'starter', now(), now() + interval '1 month', 'manual', 'manual:1');
select public.ai_start_period('00000000-0000-0000-0000-00000000aaaa', 'starter', now(), now() + interval '1 month', 'manual', 'manual:1');
select aw_test.as_postgres();
select aw_test.eq((select allowance_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000aaaa'), 300000::bigint,
  'Starter grants 300 credits once, even when repeated');

-- Reserve: worst case held before anything runs --------------------------------------------
-- Sonnet 5.5, 1,000 input at the cache-write price ($2.50) + 2,000 output ($10) = 22,500 micro-dollars
-- x 3 markup / 10 micro-dollars per unit = 6,750 units.
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into r select 'a1', public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'field_rewrite', 'claude-sonnet-5-5', 1000, 2000, 0, 'click-1');
select aw_test.eq((select (v ->> 'ok')::boolean from r where k = 'a1'), true, 'reserve ok');
select aw_test.eq((select (v ->> 'reserved_units')::bigint from r where k = 'a1'), 6750::bigint, 'worst-case hold');
select aw_test.eq((public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'field_rewrite', 'claude-sonnet-5-5', 1000, 2000, 0, 'click-1') ->> 'reason'),
  'duplicate', 'same click twice is refused');
select aw_test.as_postgres();
select aw_test.eq((select held_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000aaaa'), 6750::bigint, 'held');
select aw_test.ledger_matches('00000000-0000-0000-0000-00000000aaaa', 'after hold');

-- Settle: real tokens by type. 1,500 input x $2 + 1,000 cache reads x $0.10 + 200 output x $10
-- = 5,100 micro-dollars -> 1,530 units. The rest of the hold is released.
select aw_test.as_service();
select public.ai_mark_started((select (v ->> 'usage_id')::uuid from r where k = 'a1'), 'req_1', 1500, 1000, 0, 0);
select aw_test.eq((public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'a1'), 'succeeded', 'claude-sonnet-5-5', 1500, 200, 1000, 0, 0, 0)
  ->> 'credit_units')::bigint, 1530::bigint, 'charged actual cost');
select aw_test.eq((public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'a1'), 'succeeded', 'claude-sonnet-5-5', 99999, 99999)
  ->> 'already_closed')::boolean, true, 'settling twice changes nothing');
select aw_test.as_postgres();
select aw_test.eq((select allowance_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000aaaa'), 298470::bigint, 'allowance charged');
select aw_test.eq((select held_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000aaaa'), 0::bigint, 'hold released');
select aw_test.eq((select cost_micro_usd from public.ai_provider_costs where usage_id = (select (v ->> 'usage_id')::uuid from r where k = 'a1')),
  5100::bigint, 'provider cost recorded separately');
select aw_test.eq((select status || '/' || provider_request_id from public.ai_usage where id = (select (v ->> 'usage_id')::uuid from r where k = 'a1')),
  'succeeded/req_1', 'request status');
select aw_test.ledger_matches('00000000-0000-0000-0000-00000000aaaa', 'after settle');

-- The charge never exceeds the hold; the excess is recorded, not taken ------------------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into r select 'a2', public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'field_rewrite', 'claude-sonnet-5-5', 10, 10);
select aw_test.eq((select (v ->> 'reserved_units')::bigint from r where k = 'a2'), 100::bigint, 'minimum hold is 0.1 credit');
select aw_test.as_service();
select aw_test.eq((public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'a2'), 'succeeded', 'claude-sonnet-5-5', 10, 5000) ->> 'credit_units')::bigint,
  100::bigint, 'charge capped at the hold');
select aw_test.as_postgres();
select aw_test.eq((select uncovered_units from public.ai_usage where id = (select (v ->> 'usage_id')::uuid from r where k = 'a2')), 14906::bigint,
  'overrun recorded for the dashboard');

-- A failure Anthropic didn't bill costs nothing --------------------------------------------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into r select 'a3', public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'seo_suggest', 'claude-sonnet-5-5', 3000, 1500);
select aw_test.as_service();
select aw_test.eq((public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'a3'), 'failed', null, 0, 0, 0, 0, 0, 0, 'overloaded')
  ->> 'credit_units')::bigint, 0::bigint, 'unbilled failure is free');
-- A failure Anthropic did bill (answer cut off) is charged.
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into r select 'a4', public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'seo_suggest', 'claude-sonnet-5-5', 3000, 1500);
select aw_test.as_service();
select aw_test.eq((public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'a4'), 'failed', 'claude-sonnet-5-5', 3000, 1500, 0, 0, 0, 0, 'max_tokens')
  ->> 'credit_units')::bigint, 6300::bigint, 'billed failure is charged');
select aw_test.as_postgres();
select aw_test.ledger_matches('00000000-0000-0000-0000-00000000aaaa', 'after failures');

-- Haiku 5.5 long prompts use the higher tier; an unknown answering model is flagged ----------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into r select 'a5', public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'alt_text', 'claude-haiku-5-5', 150000, 500);
select aw_test.as_service();
select public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'a5'), 'succeeded', 'claude-haiku-5-5', 150000, 0);
select aw_test.as_postgres();
select aw_test.eq((select cost_micro_usd from public.ai_provider_costs where usage_id = (select (v ->> 'usage_id')::uuid from r where k = 'a5')),
  75000::bigint, 'Haiku over 100k tokens priced at $0.50');
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into r select 'a6', public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'alt_text', 'claude-haiku-5-5', 1000, 100);
select aw_test.as_service();
select public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'a6'), 'succeeded', 'claude-mystery-9', 1000, 100);
select aw_test.as_postgres();
select aw_test.eq((select priced_by_fallback from public.ai_provider_costs where usage_id = (select (v ->> 'usage_id')::uuid from r where k = 'a6')),
  true, 'unknown model flagged');

-- At most 4 requests in flight per business -------------------------------------------------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into r select 'b' || i, public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'field_rewrite', 'claude-sonnet-5-5', 100, 100) from generate_series(1, 5) i;
select aw_test.eq((select v ->> 'reason' from r where k = 'b5'), 'busy', 'fifth parallel request refused');
select aw_test.as_service();
select public.ai_settle((v ->> 'usage_id')::uuid, 'failed', null, 0, 0) from r where k in ('b1', 'b2', 'b3', 'b4');

-- Stale holds: a started request that never settled is charged input + full output limit,
-- capped at its hold; one that never started is released.
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into r select 's1', public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'field_rewrite', 'claude-sonnet-5-5', 1000, 1000);
insert into r select 's2', public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'field_rewrite', 'claude-sonnet-5-5', 1000, 1000);
select aw_test.as_service();
select public.ai_mark_started((select (v ->> 'usage_id')::uuid from r where k = 's1'), 'req_s1', 1000);
select aw_test.as_postgres();
update public.ai_usage set hold_expires_at = now() - interval '1 minute' where id in (select (v ->> 'usage_id')::uuid from r where k in ('s1', 's2'));
select aw_test.as_service();
select public.ai_maintenance();
select aw_test.as_postgres();
-- 1,000 x $2 + 1,000 x $10 = 12,000 micro-dollars -> 3,600 units.
select aw_test.eq((select status || ':' || credit_units from public.ai_usage where id = (select (v ->> 'usage_id')::uuid from r where k = 's1')),
  'abandoned:3600', 'started stale request charged');
select aw_test.eq((select status || ':' || credit_units from public.ai_usage where id = (select (v ->> 'usage_id')::uuid from r where k = 's2')),
  'abandoned:0', 'never-started stale request released');
select aw_test.eq((select held_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000aaaa'), 0::bigint, 'no holds left');
select aw_test.ledger_matches('00000000-0000-0000-0000-00000000aaaa', 'after sweep');

-- New period: unused allowance expires, except what open holds still need ------------------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
insert into r select 'p1', public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'field_rewrite', 'claude-sonnet-5-5', 1000, 2000);
select aw_test.as_user('00000000-0000-0000-0000-0000000000f0');
select public.ai_start_period('00000000-0000-0000-0000-00000000aaaa', 'growth', now(), now() + interval '1 month', 'manual', 'manual:2');
select aw_test.as_postgres();
select aw_test.eq((select allowance_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000aaaa'), 1506750::bigint,
  'new allowance plus what the open hold needs');
select aw_test.as_service();
select public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'p1'), 'succeeded', 'claude-sonnet-5-5', 1000, 2000);
select aw_test.as_postgres();
select aw_test.ledger_matches('00000000-0000-0000-0000-00000000aaaa', 'after new period');

-- Not enough credits: refused and logged, nothing held -------------------------------------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f0');
select public.ai_admin_adjust('00000000-0000-0000-0000-00000000cccc', 5000, 'test credits');
select aw_test.as_user('00000000-0000-0000-0000-0000000000f3');
insert into r select 'c1', public.ai_reserve('00000000-0000-0000-0000-00000000cccc', 'site_generate', 'claude-opus-5-5', 1000, 1000);
select aw_test.eq((select v ->> 'reason' from r where k = 'c1'), 'insufficient_credits', 'opus request refused');
select aw_test.eq((select (v ->> 'needed_units')::bigint from r where k = 'c1'), 7500::bigint, 'says what it needs');
select aw_test.eq((select (v ->> 'available_units')::bigint from r where k = 'c1'), 5000::bigint, 'says what is left');
select aw_test.as_postgres();
select aw_test.eq((select held_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000cccc'), 0::bigint, 'nothing held on refusal');
select aw_test.eq((select status from public.ai_usage where id = (select (v ->> 'usage_id')::uuid from r where k = 'c1')), 'rejected', 'refusal logged');

-- Allowance first, then credit lots ------------------------------------------------------------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f0');
select public.ai_start_period('00000000-0000-0000-0000-00000000cccc', 'starter', now(), now() + interval '1 month', 'manual', 'manual:c1');
select public.ai_admin_adjust('00000000-0000-0000-0000-00000000cccc', -299000, 'test: leave 1 credit of allowance');
select aw_test.as_postgres();
select aw_test.eq((select allowance_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000cccc'), 1000::bigint, 'removal takes allowance first');
select aw_test.as_user('00000000-0000-0000-0000-0000000000f3');
insert into r select 'c2', public.ai_reserve('00000000-0000-0000-0000-00000000cccc', 'field_rewrite', 'claude-sonnet-5-5', 0, 1000);
select aw_test.as_service();
select public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'c2'), 'succeeded', 'claude-sonnet-5-5', 0, 1000);
select aw_test.as_postgres();
select aw_test.eq((select allowance_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000cccc'), 0::bigint, 'allowance spent first');
select aw_test.eq((select units_left from public.ai_credit_lots where tenant_id = '00000000-0000-0000-0000-00000000cccc'), 3000::bigint, 'then the lot');
select aw_test.ledger_matches('00000000-0000-0000-0000-00000000cccc', 'allowance then lot');
select aw_test.as_user('00000000-0000-0000-0000-0000000000f0');
select aw_test.expect_error($$select public.ai_admin_adjust('00000000-0000-0000-0000-00000000cccc', -5000, 'too much')$$,
  'cannot remove more than is left');

-- Expired lots are removed by the nightly job ---------------------------------------------
select aw_test.as_postgres();
update public.ai_credit_lots set expires_at = now() - interval '1 day' where tenant_id = '00000000-0000-0000-0000-00000000cccc';
select aw_test.as_service();
select public.ai_maintenance();
select aw_test.as_postgres();
select aw_test.eq((select units_left from public.ai_credit_lots where tenant_id = '00000000-0000-0000-0000-00000000cccc'), 0::bigint, 'expired lot emptied');
select aw_test.ledger_matches('00000000-0000-0000-0000-00000000cccc', 'after lot expiry');

-- The ledger cannot be edited, even by the database owner ---------------------------------
select aw_test.expect_error($$update public.ai_credit_ledger set units = 0$$, 'ledger is append-only');

-- Platform admin use (not a member) is paid by Nexora, not the business --------------------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f0');
insert into r select 'i1', public.ai_reserve('00000000-0000-0000-0000-00000000cccc', 'site_generate', 'claude-opus-5-5', 1000, 1000);
select aw_test.eq((select (v ->> 'funding') from r where k = 'i1'), 'internal', 'platform admin use is internal');
select aw_test.as_service();
select public.ai_settle((select (v ->> 'usage_id')::uuid from r where k = 'i1'), 'succeeded', 'claude-opus-5-5', 1000, 1000);
select aw_test.as_postgres();
select aw_test.eq((select held_units + allowance_units from public.ai_wallets where tenant_id = '00000000-0000-0000-0000-00000000cccc'), 0::bigint,
  'business not charged for platform admin use');

-- Switches ------------------------------------------------------------------------------------
select aw_test.as_user('00000000-0000-0000-0000-0000000000f2');
select public.ai_set_enabled('00000000-0000-0000-0000-00000000aaaa', false);
select aw_test.eq((public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'field_rewrite', 'claude-sonnet-5-5', 10, 10) ->> 'reason'),
  'ai_off', 'business switch off refuses requests');
select aw_test.expect_error($$select public.ai_set_enabled('00000000-0000-0000-0000-00000000aaaa', true)$$, 'admin cannot switch AI back on');
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
select public.ai_set_enabled('00000000-0000-0000-0000-00000000aaaa', true);
select aw_test.as_user('00000000-0000-0000-0000-0000000000f0');
select public.admin_set_ai_disabled(null, true, 'incident');
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
select aw_test.eq((public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'field_rewrite', 'claude-sonnet-5-5', 10, 10) ->> 'reason'),
  'ai_off_platform', 'platform switch off refuses requests');
select aw_test.eq((public.ai_wallet_summary('00000000-0000-0000-0000-00000000aaaa') ->> 'enabled')::boolean, false, 'summary shows AI off');
select aw_test.as_user('00000000-0000-0000-0000-0000000000f0');
select public.admin_set_ai_disabled(null, false);

-- Background jobs (service role) may only run background features --------------------------
select aw_test.as_service();
select aw_test.expect_error($$select public.ai_reserve('00000000-0000-0000-0000-00000000aaaa', 'site_generate', 'claude-opus-5-5', 10, 10)$$,
  'service role cannot run a feature that is not for background use');
select aw_test.as_user('00000000-0000-0000-0000-0000000000f1');
select aw_test.expect_error($$select public.ai_maintenance()$$, 'members cannot run maintenance');
select aw_test.as_postgres();

select 'ALL AI WALLET CHECKS PASSED' as result;
rollback;
