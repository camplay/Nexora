-- Booking tests: business isolation, roles, free-time rules, the double-booking guard and the
-- customer's change/cancel link. Runs in one transaction and ROLLS BACK, so it is safe on any
-- database with the migrations applied.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/booking.sql

begin;

create schema nx_book;

create function nx_book.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_book.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function nx_book.expect_error(sql text, label text, pattern text default null) returns void language plpgsql as $$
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

create function nx_book.expect_count(sql text, expected bigint, label text) returns void language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || sql || ') q' into n;
  if n <> expected then raise exception 'FAIL: % (expected % rows, got %)', label, expected, n; end if;
end $$;

-- The business's local time for a day 10 days from now.
create function nx_book.at(hhmm text) returns timestamptz language sql stable as $$
  select ((((now() at time zone 'America/Boise')::date + 10) + hhmm::time) at time zone 'America/Boise')
$$;
create function nx_book.day() returns date language sql stable as $$
  select (now() at time zone 'America/Boise')::date + 10
$$;

grant usage on schema nx_book to authenticated, anon, service_role;
grant execute on all functions in schema nx_book to authenticated, anon, service_role;

-- Fixtures: business A (owner, staff, a live site), business B (owner) -----------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'staff-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';

select nx_book.as_user('00000000-0000-0000-0000-00000000000a');
create temp table b_ids as
  select (public.admin_create_tenant('Acme Lawn', 'acme-lawn')).id as a,
         (public.admin_create_tenant('Bright Detail', 'bright-detail')).id as b;
select public.create_invitation((select a from b_ids), 'owner-a@nexora.test', 'owner', repeat('a', 64));
select public.create_invitation((select b from b_ids), 'owner-b@nexora.test', 'owner', repeat('b', 64));
select nx_book.as_user('00000000-0000-0000-0000-0000000000a1');
select public.accept_invitation(repeat('a', 64));
select public.create_invitation((select a from b_ids), 'staff-a@nexora.test', 'staff', repeat('c', 64));
select nx_book.as_user('00000000-0000-0000-0000-0000000000b1');
select public.accept_invitation(repeat('b', 64));
select nx_book.as_user('00000000-0000-0000-0000-0000000000a2');
select public.accept_invitation(repeat('c', 64));

select nx_book.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.sites (tenant_id, name, slug) values ((select a from b_ids), 'Acme Lawn', 'acme-book-site');
create temp table b_site as select id from public.sites where slug = 'acme-book-site';
grant select on b_site, b_ids to authenticated, anon, service_role;
insert into public.pages (tenant_id, site_id, path, title, sections)
  values ((select a from b_ids), (select id from b_site), '', 'Home', '[{"type":"hero","data":{"heading":"Hi"}}]');
select public.publish_site((select id from b_site));

-- Owner A sets up services, hours and settings ------------------------------------------
insert into public.services (tenant_id, name, duration_min) values ((select a from b_ids), 'Lawn mowing', 60);
insert into public.services (tenant_id, name, duration_min, buffer_after_min) values ((select a from b_ids), 'Aeration', 60, 30);
insert into public.services (tenant_id, name, duration_min, is_bookable) values ((select a from b_ids), 'Hidden', 60, false);
insert into public.availability_rules (tenant_id, weekday, start_time, end_time)
  select (select a from b_ids), d, '09:00', '12:00' from generate_series(1, 7) d;
insert into public.booking_settings (tenant_id, slot_interval_min, min_notice_min, max_days_ahead, cancel_notice_min)
  values ((select a from b_ids), 30, 60, 30, 1440);
create temp table b_svc as select
  (select id from public.services where name = 'Lawn mowing') as mow,
  (select id from public.services where name = 'Aeration') as aer,
  (select id from public.services where name = 'Hidden') as hidden;
grant select on b_svc to authenticated, anon, service_role;
insert into public.contacts (tenant_id, name, phone) values ((select a from b_ids), 'Pat Lee', '+12085550101');
create temp table b_contact as select id from public.contacts where name = 'Pat Lee';
grant select on b_contact to authenticated, anon, service_role;

-- Roles: staff can book but can't change services or hours ------------------------------
select nx_book.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_book.expect_error(format($$insert into public.services (tenant_id, name) values (%L, 'x')$$, (select a from b_ids)),
  'Staff cannot add services');
select nx_book.expect_error(format($$insert into public.availability_rules (tenant_id, weekday, start_time, end_time) values (%L, 1, '13:00', '14:00')$$,
  (select a from b_ids)), 'Staff cannot change booking hours');
update public.services set name = 'pwned';
select nx_book.expect_count($$select * from public.services where name = 'pwned'$$, 0, 'Staff cannot rename services');
insert into public.appointments (tenant_id, contact_id, service_id, starts_at)
  values ((select a from b_ids), (select id from b_contact), (select mow from b_svc), nx_book.at('09:00'));
do $$ begin
  if (select service_name from public.appointments) <> 'Lawn mowing' then raise exception 'FAIL: service name not filled in'; end if;
  if (select ends_at - starts_at from public.appointments) <> interval '60 minutes' then raise exception 'FAIL: end time not filled in'; end if;
  if (select created_by from public.appointments) <> '00000000-0000-0000-0000-0000000000a2' then raise exception 'FAIL: created_by not stamped'; end if;
end $$;
select nx_book.expect_count($$select * from public.activities where type = 'appointment'$$, 1, 'Booking lands on the timeline');
select nx_book.expect_error('select manage_token_hash from public.appointments', 'Nobody in the dashboard can read the link secret');
delete from public.appointments;
select nx_book.expect_count('select id from public.appointments', 1, 'Staff cannot delete appointments');

-- Isolation: B sees and changes nothing of A's ------------------------------------------
select nx_book.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_book.expect_count('select * from public.services', 0, 'B cannot read A services');
select nx_book.expect_count('select * from public.availability_rules', 0, 'B cannot read A hours');
select nx_book.expect_count('select * from public.booking_settings', 0, 'B cannot read A booking settings');
select nx_book.expect_count('select id from public.appointments', 0, 'B cannot read A appointments');
update public.appointments set status = 'cancelled';
delete from public.services;
select nx_book.expect_error(format($$insert into public.appointments (tenant_id, contact_id, service_name, starts_at) values (%L, %L, 'x', now() + interval '1 day')$$,
  (select a from b_ids), (select id from b_contact)), 'B cannot book into A');
select nx_book.expect_error(format($$insert into public.appointments (tenant_id, contact_id, service_name, starts_at) values (%L, %L, 'x', now() + interval '1 day')$$,
  (select b from b_ids), (select id from b_contact)), 'B cannot book an A contact into B');
select nx_book.expect_error(format($$insert into public.services (tenant_id, name) values (%L, 'x')$$, (select a from b_ids)),
  'B cannot add services to A');
select nx_book.expect_error(format($$select * from public.booking_slots(%L, %L, current_date, 7)$$, (select a from b_ids), (select mow from b_svc)),
  'B cannot list A open times');
select nx_book.as_user('00000000-0000-0000-0000-0000000000a1');
select nx_book.expect_count($$select id from public.appointments where status = 'scheduled'$$, 1, 'B could not cancel A appointment');
select nx_book.expect_count('select * from public.services', 3, 'B could not delete A services');

-- Free times ------------------------------------------------------------------------------
-- Hours 9-12, 30-minute steps, 1 hour long: 9:00, 9:30, 10:00, 10:30, 11:00. 9:00 is taken,
-- so 9:30 overlaps it too: 10:00, 10:30, 11:00 remain.
select nx_book.expect_count(format('select * from public.booking_slots(%L, %L, nx_book.day(), 1)', (select a from b_ids), (select mow from b_svc)),
  3, 'Open times skip a booked hour');
select nx_book.expect_count(format('select * from public.booking_slots(%L, %L, nx_book.day(), 1)', (select a from b_ids), (select hidden from b_svc)),
  0, 'Services that are not bookable have no open times');
insert into public.availability_exceptions (tenant_id, starts_on, ends_on, reason) values ((select a from b_ids), nx_book.day(), nx_book.day(), 'Holiday');
select nx_book.expect_count(format('select * from public.booking_slots(%L, %L, nx_book.day(), 1)', (select a from b_ids), (select mow from b_svc)),
  0, 'Blocked dates have no open times');
delete from public.availability_exceptions;
select nx_book.expect_count(format('select * from public.booking_slots(%L, %L, current_date + 40, 1)', (select a from b_ids), (select mow from b_svc)),
  0, 'No open times past the booking window');

-- Double-booking guard -------------------------------------------------------------------
select nx_book.expect_error(format($$insert into public.appointments (tenant_id, contact_id, service_id, starts_at) values (%L, %L, %L, %L)$$,
  (select a from b_ids), (select id from b_contact), (select mow from b_svc), nx_book.at('09:30')),
  'Two appointments cannot overlap', 'appointments_no_overlap');
insert into public.appointments (tenant_id, contact_id, service_id, starts_at)
  values ((select a from b_ids), (select id from b_contact), (select aer from b_svc), nx_book.at('10:00'));
select nx_book.expect_error(format($$insert into public.appointments (tenant_id, contact_id, service_id, starts_at) values (%L, %L, %L, %L)$$,
  (select a from b_ids), (select id from b_contact), (select mow from b_svc), nx_book.at('11:00')),
  'The buffer after a job is kept free', 'appointments_no_overlap');
-- Cancelling frees the time.
update public.appointments set status = 'cancelled', cancel_reason = 'Rain' where service_name = 'Aeration';
insert into public.appointments (tenant_id, contact_id, service_id, starts_at)
  values ((select a from b_ids), (select id from b_contact), (select mow from b_svc), nx_book.at('11:00'));
do $$ begin
  if (select cancelled_at from public.appointments where service_name = 'Aeration') is null then raise exception 'FAIL: cancelled_at not set'; end if;
end $$;
select nx_book.expect_count($$select * from public.activities where type = 'appointment' and meta ->> 'event' = 'cancelled'$$, 1,
  'Cancellation lands on the timeline');
-- B can still book the same time in its own calendar.
select nx_book.as_user('00000000-0000-0000-0000-0000000000b1');
insert into public.contacts (tenant_id, name) values ((select b from b_ids), 'B customer');
insert into public.appointments (tenant_id, contact_id, service_name, starts_at)
  select (select b from b_ids), id, 'Detail', nx_book.at('09:00') from public.contacts;
select nx_book.expect_count('select id from public.appointments', 1, 'B has its own calendar');

-- Website booking: only the server may call it -------------------------------------------
select nx_book.as_postgres();
set local role anon;
select nx_book.expect_error(format($$select public.site_booking_options(%L)$$, (select id from b_site)), 'anon cannot call booking functions');
reset role;
select nx_book.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_book.expect_error(format($$select public.site_book(%L, %L, %L, 'x', null, '+12085550199', null, null, false, %L, null)$$,
  (select id from b_site), (select mow from b_svc), nx_book.at('10:00'), repeat('d', 64)), 'Signed-in users cannot call site_book');
select nx_book.as_postgres();

set local role service_role;
do $$
declare o jsonb; slots jsonb; r jsonb; r2 jsonb;
begin
  o := public.site_booking_options((select id from b_site));
  if jsonb_array_length(o -> 'services') <> 2 then raise exception 'FAIL: widget should list 2 bookable services, got %', o -> 'services'; end if;
  if o ->> 'timezone' <> 'America/Boise' then raise exception 'FAIL: timezone'; end if;

  slots := public.site_booking_slots((select id from b_site), (select mow from b_svc), nx_book.day(), 1);
  -- 9:00 and 11:00 are booked: only 10:00 is left (9:30 and 10:30 overlap).
  if jsonb_array_length(slots) <> 1 then raise exception 'FAIL: expected one open time, got %', slots; end if;

  r := public.site_book((select id from b_site), (select mow from b_svc), nx_book.at('10:00'), 'Pat Lee', 'PAT@example.com',
                        '+12085550101', '12 Elm St', 'Gate code 1234', true, repeat('e', 64), 'ip1');
  if (r ->> 'contact_id')::uuid <> (select id from b_contact) then raise exception 'FAIL: booking did not match the contact by phone'; end if;
  if (r ->> 'new_contact')::boolean then raise exception 'FAIL: booking duplicated the contact'; end if;
  if (select email from public.contacts where id = (select id from b_contact)) <> 'pat@example.com' then raise exception 'FAIL: email not filled in'; end if;
  if (select st.name from public.leads l join public.pipeline_stages st on st.id = l.stage_id where l.id = (r ->> 'lead_id')::uuid) <> 'Booked' then
    raise exception 'FAIL: website booking lead not in Booked'; end if;
  if not (r -> 'notify') ? 'owner-a@nexora.test' or (r -> 'notify') ? 'owner-b@nexora.test' then raise exception 'FAIL: wrong people notified'; end if;
  if (select source from public.appointments where id = (r ->> 'appointment_id')::uuid) <> 'website' then raise exception 'FAIL: source'; end if;

  -- The same time again: refused.
  begin
    r2 := public.site_book((select id from b_site), (select mow from b_svc), nx_book.at('10:00'), 'Sam', null, '+12085550102', null, null, false, repeat('f', 64), 'ip2');
    raise exception 'FAIL: a taken time was booked twice';
  exception when others then
    if sqlerrm !~ 'slot taken' then raise; end if;
  end;
  -- A time outside booking hours: refused.
  begin
    r2 := public.site_book((select id from b_site), (select mow from b_svc), nx_book.at('15:00'), 'Sam', null, '+12085550102', null, null, false, repeat('f', 64), 'ip2');
    raise exception 'FAIL: a time outside hours was booked';
  exception when others then
    if sqlerrm !~ 'slot taken' then raise; end if;
  end;
  -- A service that isn't bookable: refused.
  begin
    r2 := public.site_book((select id from b_site), (select hidden from b_svc), nx_book.at('09:30'), 'Sam', null, '+12085550102', null, null, false, repeat('f', 64), 'ip2');
    raise exception 'FAIL: a hidden service was booked';
  exception when others then
    if sqlerrm !~ 'not bookable' then raise; end if;
  end;
end $$;
select nx_book.expect_error(format($$select public.site_book(%L, %L, %L, 'Sam', null, null, null, null, false, %L, null)$$,
  (select id from b_site), (select mow from b_svc), nx_book.at('11:30'), repeat('f', 64)), 'A booking needs a phone number', 'phone required');
-- B's service can't be booked on A's site.
reset role;
select nx_book.as_user('00000000-0000-0000-0000-0000000000b1');
insert into public.services (tenant_id, name) values ((select b from b_ids), 'B service');
create temp table b_bsvc as select id from public.services;
grant select on b_bsvc to service_role;
select nx_book.as_postgres();
set local role service_role;
select nx_book.expect_error(format($$select public.site_book(%L, %L, %L, 'Sam', null, '+12085550102', null, null, false, %L, null)$$,
  (select id from b_site), (select id from b_bsvc), nx_book.at('09:30'), repeat('f', 64)), 'Another business''s service cannot be booked', 'not bookable');

-- The customer's link ------------------------------------------------------------------------
do $$
declare g jsonb; slots jsonb; r jsonb;
begin
  g := public.booking_manage_get(repeat('e', 64));
  if g ->> 'status' <> 'scheduled' or not (g ->> 'can_change')::boolean then raise exception 'FAIL: link should allow changes: %', g; end if;
  -- Its own time doesn't block moving it: 9:00 and 11:00 are taken, so 10:00 (its own) is free.
  slots := public.booking_manage_slots(repeat('e', 64), nx_book.day(), 1);
  if jsonb_array_length(slots) <> 1 then raise exception 'FAIL: reschedule times %', slots; end if;
  r := public.booking_manage_reschedule(repeat('e', 64), nx_book.at('10:00') + interval '1 day');
  if (r ->> 'starts_at')::timestamptz <> nx_book.at('10:00') + interval '1 day' then raise exception 'FAIL: reschedule'; end if;
  r := public.booking_manage_cancel(repeat('e', 64), 'Changed my mind');
  if r ->> 'status' <> 'cancelled' then raise exception 'FAIL: cancel'; end if;
  begin
    r := public.booking_manage_cancel(repeat('e', 64), null);
    raise exception 'FAIL: cancelled twice';
  exception when others then
    if sqlerrm !~ 'too late' then raise; end if;
  end;
  begin
    g := public.booking_manage_get(repeat('0', 64));
    raise exception 'FAIL: unknown link found something';
  exception when others then
    if sqlerrm !~ 'not found' then raise; end if;
  end;
end $$;
reset role;
select nx_book.expect_count($$select * from public.activities where type = 'appointment' and meta ->> 'event' = 'rescheduled'$$, 1,
  'Reschedule lands on the timeline');

-- Rate limit: 5 bookings per visitor per hour --------------------------------------------
set local role service_role;
select public.site_book((select id from b_site), (select mow from b_svc), nx_book.at('09:00') + make_interval(days => d), 'Spam',
                        null, '+1208555020' || d, null, null, false, md5(d::text) || md5(d::text), 'ip9')
  from generate_series(2, 6) d;
select nx_book.expect_error(format($$select public.site_book(%L, %L, %L, 'Spam', null, '+12085550299', null, null, false, %L, 'ip9')$$,
  (select id from b_site), (select mow from b_svc), nx_book.at('09:00') + interval '7 days', repeat('9', 64)),
  'More than 5 bookings an hour from one visitor are refused', 'too many');
reset role;

-- Suspended business: no website bookings -------------------------------------------------
select nx_book.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_tenant_status((select a from b_ids), 'suspended', 'test');
select nx_book.as_postgres();
set local role service_role;
select nx_book.expect_error(format($$select public.site_booking_options(%L)$$, (select id from b_site)),
  'A suspended business takes no bookings', 'not accepting');
reset role;

select 'ALL BOOKING CHECKS PASSED' as result;
rollback;
