-- Text message tests: who can connect numbers and see the inbox, opt-outs (STOP/START),
-- consent rules, limits, incoming texts and reminders. Runs in one transaction and ROLLS BACK.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/sms.sql

begin;

create schema nx_sms;

create function nx_sms.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_sms.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function nx_sms.expect_error(sql text, label text, pattern text default null) returns void language plpgsql as $$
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

create function nx_sms.expect_count(sql text, expected bigint, label text) returns void language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || sql || ') q' into n;
  if n <> expected then raise exception 'FAIL: % (expected % rows, got %)', label, expected, n; end if;
end $$;

-- The business's local time for a day 10 days from now.
create function nx_sms.at(hhmm text) returns timestamptz language sql stable as $$
  select ((((now() at time zone 'America/Boise')::date + 10) + hhmm::time) at time zone 'America/Boise')
$$;
create function nx_sms.day() returns date language sql stable as $$
  select (now() at time zone 'America/Boise')::date + 10
$$;

grant usage on schema nx_sms to authenticated, anon, service_role;
grant execute on all functions in schema nx_sms to authenticated, anon, service_role;

-- Fixtures: business A (owner, staff, a live site), business B (owner) -----------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'staff-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';

select nx_sms.as_user('00000000-0000-0000-0000-00000000000a');
create temp table s_ids as
  select (public.admin_create_tenant('Acme Lawn', 'acme-lawn')).id as a,
         (public.admin_create_tenant('Bright Detail', 'bright-detail')).id as b;
select public.create_invitation((select a from s_ids), 'owner-a@nexora.test', 'owner', repeat('a', 64));
select public.create_invitation((select b from s_ids), 'owner-b@nexora.test', 'owner', repeat('b', 64));
select nx_sms.as_user('00000000-0000-0000-0000-0000000000a1');
select public.accept_invitation(repeat('a', 64));
select public.create_invitation((select a from s_ids), 'staff-a@nexora.test', 'staff', repeat('c', 64));
select nx_sms.as_user('00000000-0000-0000-0000-0000000000b1');
select public.accept_invitation(repeat('b', 64));
select nx_sms.as_user('00000000-0000-0000-0000-0000000000a2');
select public.accept_invitation(repeat('c', 64));

select nx_sms.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.sites (tenant_id, name, slug) values ((select a from s_ids), 'Acme Lawn', 'acme-sms-site');
create temp table s_site as select id from public.sites where slug = 'acme-sms-site';
grant select on s_site, s_ids to authenticated, anon, service_role;
insert into public.pages (tenant_id, site_id, path, title, sections)
  values ((select a from s_ids), (select id from s_site), '', 'Home', '[{"type":"hero","data":{"heading":"Hi"}}]');
select public.publish_site((select id from s_site));


insert into public.contacts (tenant_id, name, phone) values ((select a from s_ids), 'Pat Lee', '+12085550101');
grant select on s_ids to service_role;

-- Only platform admins connect numbers ----------------------------------------------------
select nx_sms.expect_error(format($$select public.admin_set_messaging_account(%L, '+12085550000', null, null, 'active', 'approved', 'approved', 100)$$,
  (select a from s_ids)), 'An owner cannot connect a number');
select nx_sms.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_messaging_account((select a from s_ids), '+12085550000', null, null, 'active', 'approved', 'approved', 100);
select nx_sms.expect_error(format($$select public.admin_set_messaging_account(%L, '', null, null, 'active', 'approved', 'approved', 100)$$,
  (select b from s_ids)), 'An active account needs a number');

-- Owner A picks automatic texts but can't change the number --------------------------------
select nx_sms.as_user('00000000-0000-0000-0000-0000000000a1');
update public.messaging_accounts set send_reminders = false, owner_alert_phone = '+12085550199';
select nx_sms.expect_count('select * from public.messaging_accounts where not send_reminders', 1, 'Owner A turns reminders off');
update public.messaging_accounts set send_reminders = true;
select nx_sms.expect_error($$update public.messaging_accounts set phone_number = '+12085551111'$$, 'Owner cannot change the number');
select nx_sms.expect_error($$update public.messaging_accounts set monthly_limit = 100000$$, 'Owner cannot raise the limit');
select nx_sms.as_user('00000000-0000-0000-0000-0000000000a2');
update public.messaging_accounts set owner_alerts = false;
select nx_sms.expect_count('select * from public.messaging_accounts where not owner_alerts', 0, 'Staff cannot change texting settings');

-- Sending rules (server only) ------------------------------------------------------------
select nx_sms.as_postgres();
set local role anon;
select nx_sms.expect_error(format($$select public.sms_queue(%L, '+12085550101', 'hi', 'manual', null, null, true)$$, (select a from s_ids)),
  'anon cannot queue texts');
reset role;
select nx_sms.as_user('00000000-0000-0000-0000-0000000000a1');
select nx_sms.expect_error(format($$select public.sms_queue(%L, '+12085550101', 'hi', 'manual', null, null, true)$$, (select a from s_ids)),
  'Signed-in users cannot call sms_queue directly');
select nx_sms.as_postgres();
set local role service_role;
do $$
declare r jsonb; a uuid := (select a from s_ids); b uuid := (select b from s_ids);
begin
  r := public.sms_queue(a, '+12085550101', 'Your booking is confirmed', 'confirmation', null, null, false);
  if r ->> 'status' <> 'blocked' or r ->> 'reason' <> 'no consent' then raise exception 'FAIL: confirmation without consent: %', r; end if;
  r := public.sms_queue(a, '+12085550101', 'Hi Pat', 'manual', null, '00000000-0000-0000-0000-0000000000a2', false);
  if r ->> 'reason' <> 'no consent' then raise exception 'FAIL: manual text to a stranger: %', r; end if;
  r := public.sms_queue(a, '+12085550101', 'Hi Pat', 'manual', null, '00000000-0000-0000-0000-0000000000b1', false);
  raise exception 'FAIL: a member of B sent as A';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
end $$;
do $$
declare r jsonb; a uuid := (select a from s_ids);
begin
  perform public.sms_record_consent(a, '+12085550101', 'booking_form');
  r := public.sms_queue(a, '+12085550101', 'Your booking is confirmed', 'confirmation', null, null, false);
  if r ->> 'status' <> 'queued' or r ->> 'from' <> '+12085550000' then raise exception 'FAIL: consented confirmation: %', r; end if;
  perform public.sms_mark_sent((r ->> 'message_id')::uuid, 'SM' || repeat('a', 32), 'sent', null);
  perform public.sms_status_update('SM' || repeat('a', 32), 'delivered', null);
  if (select status from public.messages where id = (r ->> 'message_id')::uuid) <> 'delivered' then raise exception 'FAIL: delivery status'; end if;
  perform public.sms_status_update('SM' || repeat('a', 32), 'sent', null);
  if (select status from public.messages where id = (r ->> 'message_id')::uuid) <> 'delivered' then raise exception 'FAIL: status went backwards'; end if;
  r := public.sms_queue(a, '+12085550101', 'Test mode', 'confirmation', null, null, true);
  if r ->> 'status' <> 'simulated' then raise exception 'FAIL: test mode should simulate: %', r; end if;
  r := public.sms_queue((select b from s_ids), '+12085550101', 'x', 'manual', null, null, false);
  if r ->> 'reason' <> 'texting not set up' then raise exception 'FAIL: B has no number: %', r; end if;
end $$;

-- Incoming texts: STOP, START, HELP, duplicates ------------------------------------------
do $$
declare r jsonb; a uuid := (select a from s_ids);
begin
  r := public.sms_receive('+19999999999', '+12085550101', 'hi', 'SM' || repeat('0', 32), null);
  if (r ->> 'known')::boolean then raise exception 'FAIL: unknown number matched a business'; end if;
  r := public.sms_receive('+12085550000', '+12085550101', 'Running late?', 'SM' || repeat('b', 32), null);
  if (r ->> 'tenant_id')::uuid <> a or r ->> 'contact_name' <> 'Pat Lee' then raise exception 'FAIL: inbound routing: %', r; end if;
  r := public.sms_receive('+12085550000', '+12085550101', 'Running late?', 'SM' || repeat('b', 32), null);
  if not (r ->> 'duplicate')::boolean then raise exception 'FAIL: duplicate webhook filed twice'; end if;
  if (select unread_count from public.conversations where phone = '+12085550101' and tenant_id = a) <> 1 then raise exception 'FAIL: unread count'; end if;
  r := public.sms_receive('+12085550000', '+12085550101', 'Stop', 'SM' || repeat('c', 32), 'STOP');
  if r ->> 'keyword' <> 'STOP' then raise exception 'FAIL: STOP not recognized'; end if;
  r := public.sms_queue(a, '+12085550101', 'Reminder', 'reminder', null, null, false);
  if r ->> 'reason' <> 'opted out' then raise exception 'FAIL: texted someone who opted out: %', r; end if;
  r := public.sms_queue(a, '+12085550101', 'Sorry', 'manual', null, '00000000-0000-0000-0000-0000000000a1', false);
  if r ->> 'reason' <> 'opted out' then raise exception 'FAIL: manual text after STOP: %', r; end if;
  r := public.sms_receive('+12085550000', '+12085550101', 'start', 'SM' || repeat('d', 32), null);
  if r ->> 'keyword' <> 'START' then raise exception 'FAIL: START not recognized'; end if;
  r := public.sms_queue(a, '+12085550101', 'Welcome back', 'reminder', null, null, false);
  if r ->> 'status' <> 'queued' then raise exception 'FAIL: START should opt back in: %', r; end if;
  -- A new customer who texts first can get a reply.
  r := public.sms_receive('+12085550000', '+12085550177', 'Do you mow on Saturdays?', 'SM' || repeat('e', 32), null);
  r := public.sms_queue(a, '+12085550177', 'Yes we do!', 'manual', null, '00000000-0000-0000-0000-0000000000a2', false);
  if r ->> 'status' <> 'queued' then raise exception 'FAIL: reply to someone who texted first: %', r; end if;
  -- Ten texts an hour to one number, then blocked.
  for i in 1..9 loop perform public.sms_queue(a, '+12085550177', 'x' || i, 'manual', null, null, false); end loop;
  r := public.sms_queue(a, '+12085550177', 'one too many', 'manual', null, null, false);
  if r ->> 'reason' <> 'too many texts to this number' then raise exception 'FAIL: hourly limit: %', r; end if;
end $$;
reset role;

-- Inbox isolation and read state -----------------------------------------------------------
select nx_sms.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_sms.expect_count(format('select * from public.conversations where tenant_id = %L', (select a from s_ids)), 0, 'B cannot read A conversations');
select nx_sms.expect_count(format('select * from public.messages where tenant_id = %L', (select a from s_ids)), 0, 'B cannot read A messages');
select nx_sms.expect_count('select * from public.sms_consents', 0, 'B cannot read A consents');
select nx_sms.expect_count('select * from public.messaging_accounts', 0, 'B cannot read A texting account');
update public.conversations set unread_count = 0;
select nx_sms.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_sms.expect_count('select * from public.conversations where unread_count > 0', 2, 'B could not mark A conversations read');
update public.conversations set unread_count = 0 where phone = '+12085550101';
select nx_sms.expect_count($$select * from public.conversations where phone = '+12085550101' and unread_count = 0$$, 1, 'Staff marks a conversation read');
select nx_sms.expect_error($$update public.conversations set unread_count = 5$$, 'Unread can only be cleared');
select nx_sms.expect_error($$insert into public.messages (tenant_id, conversation_id, direction, kind, body, status)
  select tenant_id, id, 'outbound', 'manual', 'x', 'sent' from public.conversations limit 1$$, 'Members cannot write messages directly');
select nx_sms.expect_error($$update public.sms_consents set opted_out_at = null$$, 'Members cannot edit consent records');
select nx_sms.expect_count($$select * from public.activities where type = 'sms'$$, 3, 'Texts from a known contact land on their timeline');

-- Reminders: tomorrow's opted-in appointments, claimed once ---------------------------------
select nx_sms.as_postgres();
insert into public.appointments (tenant_id, contact_id, service_name, starts_at, sms_opt_in)
  select (select a from s_ids), id, 'Mowing', ((((now() at time zone 'America/Boise')::date + 1) + time '10:00') at time zone 'America/Boise'), true
  from public.contacts where name = 'Pat Lee';
insert into public.appointments (tenant_id, contact_id, service_name, starts_at, sms_opt_in)
  select (select a from s_ids), id, 'No texts please', ((((now() at time zone 'America/Boise')::date + 1) + time '13:00') at time zone 'America/Boise'), false
  from public.contacts where name = 'Pat Lee';
set local role service_role;
select nx_sms.expect_count('select * from public.sms_claim_reminders(50)', 1, 'One reminder is due (the other customer said no to texts)');
select nx_sms.expect_count('select * from public.sms_claim_reminders(50)', 0, 'A reminder is only claimed once');
reset role;

select 'ALL SMS CHECKS PASSED' as result;
rollback;
