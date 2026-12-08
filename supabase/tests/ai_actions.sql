-- AI actions: proposals, autonomy modes, approvals, running and the kill switch.
-- Runs inside one transaction and ROLLS BACK. Any failed check raises an exception.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ai_actions.sql

begin;

create schema aa_test;

create function aa_test.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function aa_test.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;

create function aa_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function aa_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;

create function aa_test.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;

grant usage on schema aa_test to authenticated, service_role;
grant execute on all functions in schema aa_test to authenticated, service_role;

-- Fixtures ---------------------------------------------------------------------------
-- e1 owner, e2 admin, e3 staff, e4 viewer of business A; e5 owner of business B.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'owner@aa.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'admin@aa.test'),
  ('00000000-0000-0000-0000-0000000000e3', 'staff@aa.test'),
  ('00000000-0000-0000-0000-0000000000e4', 'viewer@aa.test'),
  ('00000000-0000-0000-0000-0000000000e5', 'owner-b@aa.test');
update public.profiles set full_name = 'Sam Admin' where id = '00000000-0000-0000-0000-0000000000e2';
insert into public.tenants (id, name, slug) values
  ('00000000-0000-0000-0000-0000000aaa01', 'Actions A', 'actions-a'),
  ('00000000-0000-0000-0000-0000000bbb01', 'Actions B', 'actions-b');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000aaa01', '00000000-0000-0000-0000-0000000000e1', 'owner'),
  ('00000000-0000-0000-0000-0000000aaa01', '00000000-0000-0000-0000-0000000000e2', 'admin'),
  ('00000000-0000-0000-0000-0000000aaa01', '00000000-0000-0000-0000-0000000000e3', 'staff'),
  ('00000000-0000-0000-0000-0000000aaa01', '00000000-0000-0000-0000-0000000000e4', 'viewer'),
  ('00000000-0000-0000-0000-0000000bbb01', '00000000-0000-0000-0000-0000000000e5', 'owner');
insert into public.contacts (id, tenant_id, name, phone) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000aaa01', 'Pat Lee', '+12085550111'),
  ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000bbb01', 'B customer', '+12085550112');
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated, service_role;

-- Defaults: the business-wide ceiling starts at Advisory -------------------------------
select aa_test.as_user('00000000-0000-0000-0000-0000000000e3');
select aa_test.eq(public.ai_action_modes('00000000-0000-0000-0000-0000000aaa01') ->> 'ceiling', 'advisory', 'ceiling defaults to advisory');
select aa_test.eq((select x ->> 'effective_mode' from jsonb_array_elements(public.ai_action_modes('00000000-0000-0000-0000-0000000aaa01') -> 'types') x
  where x ->> 'key' = 'task.create'), 'advisory', 'task.create is a suggestion under the default ceiling');
select aa_test.eq((select x ->> 'effective_mode' from jsonb_array_elements(public.ai_action_modes('00000000-0000-0000-0000-0000000aaa01') -> 'types') x
  where x ->> 'key' = 'email.send'), 'advisory', 'unbuilt actions are suggestions at most');
select aa_test.expect_error($$select public.ai_action_modes('00000000-0000-0000-0000-0000000bbb01')$$, 'cannot read another business''s modes');

-- Settings: who may change what ----------------------------------------------------------
select aa_test.expect_error($$select public.ai_set_autonomy_ceiling('00000000-0000-0000-0000-0000000aaa01', 'autonomous')$$, 'staff cannot raise the ceiling');
select aa_test.expect_error($$select public.ai_set_action_policy('00000000-0000-0000-0000-0000000aaa01', 'task.create', 'autonomous')$$, 'staff cannot set modes');
select aa_test.as_user('00000000-0000-0000-0000-0000000000e2');
select aa_test.expect_error($$select public.ai_set_autonomy_ceiling('00000000-0000-0000-0000-0000000aaa01', 'autonomous')$$, 'admin cannot raise the ceiling');
select aa_test.expect_error($$select public.ai_set_action_policy('00000000-0000-0000-0000-0000000aaa01', 'lead.move', 'autonomous')$$, 'above Nexora''s ceiling');
select aa_test.expect_error($$select public.ai_set_action_policy('00000000-0000-0000-0000-0000000aaa01', 'email.send', 'approval')$$, 'unbuilt action above advisory');
select aa_test.as_user('00000000-0000-0000-0000-0000000000e1');
select public.ai_set_autonomy_ceiling('00000000-0000-0000-0000-0000000aaa01', 'autonomous');
select aa_test.as_user('00000000-0000-0000-0000-0000000000e2');
-- The admin grants autonomy for tasks (limit 2 a day); notes stay on approval.
select public.ai_set_action_policy('00000000-0000-0000-0000-0000000aaa01', 'task.create', 'autonomous', 2);
select aa_test.as_postgres();
select aa_test.eq((select granted_by from public.ai_action_policies where action_type = 'task.create'
  and tenant_id = '00000000-0000-0000-0000-0000000aaa01'), '00000000-0000-0000-0000-0000000000e2'::uuid, 'grant recorded against the admin');
select aa_test.eq((select count(*) from public.audit_log where tenant_id = '00000000-0000-0000-0000-0000000aaa01' and action in ('ai.policy_changed', 'ai.ceiling_changed')),
  2::bigint, 'settings changes audited');

-- Propose ----------------------------------------------------------------------------------
select aa_test.as_user('00000000-0000-0000-0000-0000000000e4');
select aa_test.expect_error($$select public.ai_propose_action('00000000-0000-0000-0000-0000000aaa01', 'contact.note', '{"body":"x"}', 'Note')$$,
  'viewers cannot trigger actions');
select aa_test.as_user('00000000-0000-0000-0000-0000000000e3');
select aa_test.expect_error($$select public.ai_propose_action('00000000-0000-0000-0000-0000000aaa01', 'contact.note', '{"body":"x"}', 'Note',
  '00000000-0000-0000-0000-00000000c002')$$, 'cannot point an action at another business''s contact');
select aa_test.expect_error($$select public.ai_propose_action('00000000-0000-0000-0000-0000000bbb01', 'contact.note', '{"body":"x"}', 'Note')$$,
  'cannot propose for another business');
insert into r select 'note', public.ai_propose_action('00000000-0000-0000-0000-0000000aaa01', 'contact.note',
  '{"contactId":"00000000-0000-0000-0000-00000000c001","body":"Prefers mornings"}', 'Add a note: prefers mornings',
  '00000000-0000-0000-0000-00000000c001', null, null, 'test', 't1', 'note-1');
select aa_test.eq((select v ->> 'mode' || '/' || (v ->> 'status') from r where k = 'note'), 'approval/proposed', 'note waits for approval');
select aa_test.eq(public.ai_propose_action('00000000-0000-0000-0000-0000000aaa01', 'contact.note', '{}', 'again', null, null, null, null, null, 'note-1') ->> 'id',
  (select v ->> 'id' from r where k = 'note'), 'same idempotency key returns the same action');

-- Autonomous within the daily limit, then approval.
select aa_test.as_service();
insert into r select 't1', public.ai_propose_action('00000000-0000-0000-0000-0000000aaa01', 'task.create', '{"title":"Call back"}', 'Task: call back');
insert into r select 't2', public.ai_propose_action('00000000-0000-0000-0000-0000000aaa01', 'task.create', '{"title":"Send quote"}', 'Task: send quote');
insert into r select 't3', public.ai_propose_action('00000000-0000-0000-0000-0000000aaa01', 'task.create', '{"title":"Third"}', 'Task: third');
insert into r select 't4', public.ai_propose_action('00000000-0000-0000-0000-0000000aaa01', 'task.create', '{"title":"Checked"}', 'Task: checked',
  null, null, null, null, null, null, true);
select aa_test.eq((select v ->> 'status' from r where k = 't1'), 'approved', 'autonomous action is approved straight away');
select aa_test.eq((select v ->> 'mode' from r where k = 't3'), 'approval', 'over the daily limit needs approval');
select aa_test.eq((select v ->> 'mode' from r where k = 't4'), 'approval', 'failed app checks need approval');

-- Claim and finish (autonomous: service role only) --------------------------------------
select aa_test.as_user('00000000-0000-0000-0000-0000000000e1');
select aa_test.expect_error(format($$select public.ai_claim_action(%L)$$, (select v ->> 'id' from r where k = 't1')),
  'a person cannot run an autonomous action');
select aa_test.as_service();
insert into r select 'c1', public.ai_claim_action((select (v ->> 'id')::uuid from r where k = 't1'));
select aa_test.eq((select (v ->> 'ok')::boolean from r where k = 'c1'), true, 'claim ok');
select aa_test.eq((select v #>> '{action,params,title}' from r where k = 'c1'), 'Call back', 'claim returns the params');
select aa_test.eq(public.ai_claim_action((select (v ->> 'id')::uuid from r where k = 't1')) ->> 'reason', 'not_approved', 'cannot claim twice');
select public.ai_finish_action((select (v ->> 'id')::uuid from r where k = 't1'), true, '{"task_id":"x"}');
select aa_test.expect_error(format($$select public.ai_finish_action(%L, true)$$, (select v ->> 'id' from r where k = 't1')), 'cannot finish twice');
select aa_test.as_postgres();
select aa_test.eq((select status from public.ai_actions where id = (select (v ->> 'id')::uuid from r where k = 't1')), 'succeeded', 'succeeded');

-- Approval: role checks, edits, run by the approver, timeline entry ---------------------
select aa_test.as_user('00000000-0000-0000-0000-0000000000e4');
select aa_test.eq((select count(*) from public.ai_actions), 0::bigint, 'viewers do not see the action queue');
select aa_test.expect_error(format($$select public.ai_decide_action(%L, true)$$, (select v ->> 'id' from r where k = 'note')), 'viewer cannot approve');
select aa_test.as_user('00000000-0000-0000-0000-0000000000e5');
select aa_test.eq((select count(*) from public.ai_actions), 0::bigint, 'other business sees none');
select aa_test.expect_error(format($$select public.ai_decide_action(%L, true)$$, (select v ->> 'id' from r where k = 'note')), 'other business cannot approve');
select aa_test.as_user('00000000-0000-0000-0000-0000000000e2');
select aa_test.eq(public.ai_decide_action((select (v ->> 'id')::uuid from r where k = 'note'), true,
  '{"contactId":"00000000-0000-0000-0000-00000000c001","body":"Prefers early mornings"}') ->> 'status', 'approved', 'admin approves with an edit');
select aa_test.expect_error(format($$select public.ai_decide_action(%L, false)$$, (select v ->> 'id' from r where k = 'note')), 'cannot decide twice');
select aa_test.as_user('00000000-0000-0000-0000-0000000000e3');
select aa_test.expect_error(format($$select public.ai_claim_action(%L)$$, (select v ->> 'id' from r where k = 'note')), 'only the approver runs it');
select aa_test.as_user('00000000-0000-0000-0000-0000000000e2');
insert into r select 'c2', public.ai_claim_action((select (v ->> 'id')::uuid from r where k = 'note'));
select aa_test.eq((select v #>> '{action,params,body}' from r where k = 'c2'), 'Prefers early mornings', 'edited params are used');
select public.ai_finish_action((select (v ->> 'id')::uuid from r where k = 'note'), true, '{"activity_body":"Prefers early mornings"}');
select aa_test.as_postgres();
select aa_test.eq((select body || '|' || (meta ->> 'approved_by_name') || '|' || actor_id::text from public.activities
  where contact_id = '00000000-0000-0000-0000-00000000c001' and type = 'ai'),
  'Prefers early mornings|Sam Admin|00000000-0000-0000-0000-0000000000e2', 'AI entry on the timeline, with the approver');

-- Reject.
select aa_test.as_user('00000000-0000-0000-0000-0000000000e3');
select aa_test.eq(public.ai_decide_action((select (v ->> 'id')::uuid from r where k = 't3'), false, null, 'Not needed') ->> 'status',
  'rejected', 'staff rejects');

-- Kill switch: approved work cannot run, approvals are refused ---------------------------
select aa_test.as_user('00000000-0000-0000-0000-0000000000e3');
select public.ai_decide_action((select (v ->> 'id')::uuid from r where k = 't4'), true);
select aa_test.as_user('00000000-0000-0000-0000-0000000000e2');
select public.ai_set_enabled('00000000-0000-0000-0000-0000000aaa01', false);
select aa_test.as_user('00000000-0000-0000-0000-0000000000e3');
select aa_test.eq(public.ai_claim_action((select (v ->> 'id')::uuid from r where k = 't4')) ->> 'reason', 'ai_off', 'AI off: approved action does not run');
select aa_test.as_service();
select aa_test.eq(public.ai_propose_action('00000000-0000-0000-0000-0000000aaa01', 'task.create', '{"title":"x"}', 'x') ->> 'mode', 'off',
  'AI off: nothing is proposed');
select aa_test.eq(public.ai_claim_action((select (v ->> 'id')::uuid from r where k = 't2')) ->> 'reason', 'ai_off', 'AI off: autonomous action does not run');
select aa_test.as_user('00000000-0000-0000-0000-0000000000e1');
select public.ai_set_enabled('00000000-0000-0000-0000-0000000aaa01', true);

-- Autonomy falls back when the person who granted it loses the role ---------------------
select aa_test.as_postgres();
update public.tenant_members set role = 'staff' where user_id = '00000000-0000-0000-0000-0000000000e2'
  and tenant_id = '00000000-0000-0000-0000-0000000aaa01';
select aa_test.as_service();
select aa_test.eq(public.ai_claim_action((select (v ->> 'id')::uuid from r where k = 't2')) ->> 'reason', 'needs_approval',
  'grantor lost the role: autonomous action goes back for approval');
select aa_test.as_postgres();
select aa_test.eq((select status || '/' || mode from public.ai_actions where id = (select (v ->> 'id')::uuid from r where k = 't2')),
  'proposed/approval', 'now waiting for approval');

-- Expiry ---------------------------------------------------------------------------------
update public.ai_actions set expires_at = now() - interval '1 minute' where id = (select (v ->> 'id')::uuid from r where k = 't2');
select aa_test.as_service();
select aa_test.eq((public.ai_maintenance() ->> 'actions_expired')::integer >= 1, true, 'nightly job expires old proposals');
select aa_test.as_postgres();
select aa_test.eq((select status from public.ai_actions where id = (select (v ->> 'id')::uuid from r where k = 't2')), 'expired', 'expired');

-- No direct writes -------------------------------------------------------------------------
select aa_test.as_user('00000000-0000-0000-0000-0000000000e1');
select aa_test.expect_error($$update public.ai_actions set status = 'approved'$$, 'owner cannot write actions directly');
select aa_test.expect_error($$insert into public.ai_action_policies (tenant_id, action_type, mode)
  values ('00000000-0000-0000-0000-0000000aaa01', 'lead.move', 'autonomous')$$, 'owner cannot write policies directly');
select aa_test.expect_error($$update public.ai_action_types set max_mode = 'autonomous'$$, 'owner cannot change Nexora''s ceilings');
select aa_test.expect_error($$insert into public.activities (tenant_id, contact_id, type, body)
  values ('00000000-0000-0000-0000-0000000aaa01', '00000000-0000-0000-0000-00000000c001', 'ai', 'fake')$$, 'members cannot forge AI timeline entries');

select aa_test.as_postgres();
select 'ALL AI ACTION CHECKS PASSED';
rollback;
