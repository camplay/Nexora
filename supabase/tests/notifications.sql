-- Notification tests: who gets each event, mutes, collapsing, read state and isolation.
-- Runs in one transaction and ROLLS BACK, so it is safe on any database with the migrations.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/notifications.sql

begin;

create schema nt_test;
create function nt_test.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function nt_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
create function nt_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;
create function nt_test.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;
grant usage on schema nt_test to authenticated;
grant execute on all functions in schema nt_test to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'owner@nt.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'admin@nt.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'staff@nt.test'),
  ('00000000-0000-0000-0000-0000000000d4', 'viewer@nt.test'),
  ('00000000-0000-0000-0000-0000000000d5', 'other@nt.test');
insert into public.tenants (id, name, slug, timezone) values
  ('00000000-0000-0000-0000-0000000dd001', 'Notify A', 'notify-a', 'America/Boise'),
  ('00000000-0000-0000-0000-0000000dd002', 'Notify B', 'notify-b', 'America/Boise');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-0000000000d1', 'owner'),
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-0000000000d2', 'admin'),
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-0000000000d3', 'staff'),
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-0000000000d4', 'viewer'),
  ('00000000-0000-0000-0000-0000000dd002', '00000000-0000-0000-0000-0000000000d5', 'owner');
insert into public.contacts (id, tenant_id, name, phone) values
  ('00000000-0000-0000-0000-00000d0d0001', '00000000-0000-0000-0000-0000000dd001', 'Pat Rivera', '+12085550111'),
  ('00000000-0000-0000-0000-00000d0d0002', '00000000-0000-0000-0000-0000000dd002', 'Other Biz Customer', '+12085550122');

create function nt_test.count_for(u uuid, k text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = u and kind = k
$$;

-- Website message: staff and up, not viewers, not the other business ---------------------
insert into public.activities (tenant_id, contact_id, type, body) values
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0001', 'form', 'My furnace is making a noise');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d1', 'lead'), 1, 'owner told about a website message');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d3', 'lead'), 1, 'staff told about a website message');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d4', 'lead'), 0, 'viewer not told');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d5', 'lead'), 0, 'other business not told');
select nt_test.eq((select href from public.notifications where user_id = '00000000-0000-0000-0000-0000000000d3' and kind = 'lead'),
  '/app/notify-a/contacts/00000000-0000-0000-0000-00000d0d0001', 'links to the contact');
select nt_test.eq((select title from public.notifications where user_id = '00000000-0000-0000-0000-0000000000d3' and kind = 'lead'),
  'New website message from Pat Rivera', 'names the customer');
-- Notes don't notify.
insert into public.activities (tenant_id, contact_id, type, body) values
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0001', 'note', 'internal');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d1', 'lead'), 1, 'notes do not notify');

-- Texts collapse per conversation while unread ---------------------------------------------
insert into public.conversations (id, tenant_id, phone, contact_id) values
  ('00000000-0000-0000-0000-00000d0d0101', '00000000-0000-0000-0000-0000000dd001', '+12085550111', '00000000-0000-0000-0000-00000d0d0001');
insert into public.messages (tenant_id, conversation_id, direction, kind, body, status) values
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0101', 'inbound', 'inbound', 'Hello?', 'received'),
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0101', 'inbound', 'inbound', 'Are you there?', 'received'),
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0101', 'outbound', 'manual', 'Yes!', 'sent');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d3', 'text'), 1, 'two texts in one chat = one notification');
select nt_test.eq((select body from public.notifications where user_id = '00000000-0000-0000-0000-0000000000d3' and kind = 'text'),
  'Are you there?', 'shows the latest text');

-- Online booking ------------------------------------------------------------------------
insert into public.appointments (tenant_id, contact_id, service_name, starts_at, ends_at, status, source) values
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0001', 'Tune-up', now() + interval '2 days', now() + interval '2 days 1 hour', 'scheduled', 'website'),
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0001', 'Repair', now() + interval '3 days', now() + interval '3 days 1 hour', 'scheduled', 'manual');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d2', 'booking'), 1, 'only online bookings notify');

-- AI approvals go to people who may approve that type -------------------------------------
-- campaign.launch needs an admin; task.create needs staff.
insert into public.ai_actions (tenant_id, action_type, params, summary, proposed_by, mode, status, expires_at) values
  ('00000000-0000-0000-0000-0000000dd001', 'campaign.launch', '{}', 'Launch the spring campaign', 'system', 'approval', 'proposed', now() + interval '1 day'),
  ('00000000-0000-0000-0000-0000000dd001', 'task.create', '{}', 'Call Pat back', 'system', 'approval', 'proposed', now() + interval '1 day'),
  ('00000000-0000-0000-0000-0000000dd001', 'task.create', '{}', 'Advice only', 'system', 'advisory', 'proposed', now() + interval '1 day');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d2', 'approval'), 2, 'admin told about both approvals');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d3', 'approval'), 1, 'staff told only about what staff may approve');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d4', 'approval'), 0, 'viewer never told');

-- Failed automation runs: admins only, collapsed per automation ---------------------------
insert into public.automations (id, tenant_id, name, trigger, steps) values
  ('00000000-0000-0000-0000-00000d0d0201', '00000000-0000-0000-0000-0000000dd001', 'Follow up', 'lead_created', '[{"type":"tag","tag":"x"}]');
insert into public.automation_runs (id, tenant_id, automation_id, contact_id) values
  ('00000000-0000-0000-0000-00000d0d0301', '00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0201', '00000000-0000-0000-0000-00000d0d0001'),
  ('00000000-0000-0000-0000-00000d0d0302', '00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0201', '00000000-0000-0000-0000-00000d0d0001');
update public.automation_runs set status = 'failed', last_error = 'No phone number' where tenant_id = '00000000-0000-0000-0000-0000000dd001';
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d2', 'automation_failed'), 1, 'two failures of one automation = one notification');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d3', 'automation_failed'), 0, 'staff not told about failures');

-- Read state, RLS and mutes ---------------------------------------------------------------
select nt_test.as_user('00000000-0000-0000-0000-0000000000d3');
select nt_test.eq((select count(*)::int from public.notifications), (select count(*)::int from public.notifications where user_id = '00000000-0000-0000-0000-0000000000d3'), 'staff sees only their own');
select nt_test.eq((select count(*)::int from public.notifications where user_id <> '00000000-0000-0000-0000-0000000000d3'), 0, 'nobody else''s rows visible');
update public.notifications set read_at = now() where kind = 'text';
select nt_test.expect_error($$update public.notifications set title = 'hacked'$$, 'only read_at can change');
select nt_test.expect_error($$insert into public.notifications (tenant_id, user_id, kind, title, href) values
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-0000000000d3', 'lead', 'x', '/app/notify-a')$$, 'people cannot create notifications');
select nt_test.expect_error($$select app.notify('00000000-0000-0000-0000-0000000dd001', 'lead', 'x', null, '', 'viewer', null)$$, 'people cannot call the fan-out');
insert into public.notification_prefs (tenant_id, user_id, muted) values ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-0000000000d3', '{text}');
select nt_test.expect_error($$insert into public.notification_prefs (tenant_id, user_id, muted) values ('00000000-0000-0000-0000-0000000dd002', '00000000-0000-0000-0000-0000000000d3', '{}')$$,
  'cannot save preferences in a business you are not in');
select nt_test.expect_error($$insert into public.notification_prefs (tenant_id, user_id, muted) values ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-0000000000d1', '{}')$$,
  'cannot save someone else''s preferences');
select nt_test.as_user('00000000-0000-0000-0000-0000000000d1');
update public.notifications set read_at = now() where user_id = '00000000-0000-0000-0000-0000000000d3';
select nt_test.as_postgres();
select nt_test.eq((select count(*)::int from public.notifications where user_id = '00000000-0000-0000-0000-0000000000d3' and read_at is not null), 1,
  'owner could not mark staff notifications read');

-- After reading, a new text starts a new notification; a muted person gets none.
insert into public.messages (tenant_id, conversation_id, direction, kind, body, status) values
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0101', 'inbound', 'inbound', 'One more thing', 'received');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d3', 'text'), 1, 'muted staff gets no new text notification');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d1', 'text'), 1, 'owner''s unread one is refreshed, not duplicated');
update public.notifications set read_at = now() where user_id = '00000000-0000-0000-0000-0000000000d1' and kind = 'text';
insert into public.messages (tenant_id, conversation_id, direction, kind, body, status) values
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0101', 'inbound', 'inbound', 'Hello again', 'received');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d1', 'text'), 2, 'a text after reading starts a new notification');

-- Suspended businesses don't notify.
update public.tenants set status = 'suspended' where id = '00000000-0000-0000-0000-0000000dd001';
insert into public.activities (tenant_id, contact_id, type, body) values
  ('00000000-0000-0000-0000-0000000dd001', '00000000-0000-0000-0000-00000d0d0001', 'form', 'while suspended');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d1', 'lead'), 1, 'suspended business sends nothing');
update public.tenants set status = 'active' where id = '00000000-0000-0000-0000-0000000dd001';

-- Housekeeping removes old read rows only.
update public.notifications set read_at = now() - interval '61 days' where user_id = '00000000-0000-0000-0000-0000000000d2' and kind = 'lead';
select nt_test.eq(public.notifications_prune() >= 1, true, 'prune removes old read rows');
select nt_test.eq(nt_test.count_for('00000000-0000-0000-0000-0000000000d2', 'booking'), 1, 'prune keeps recent rows');

select 'ALL NOTIFICATION CHECKS PASSED';
rollback;
