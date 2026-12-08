-- Phase 4, part 1: online booking.
--
-- Services (with length and travel/setup buffers), weekly booking hours, blocked dates, and
-- appointments linked to contacts and leads. Same rules as the rest of the schema: every row
-- carries tenant_id, RLS is forced, children reference parents together with tenant_id.
--
-- Double-booking guard: each appointment stores the time it blocks (its start minus the
-- buffer before, to its end plus the buffer after), and an exclusion constraint refuses two
-- scheduled appointments of one business whose blocked times overlap. Two people racing for
-- the same slot can't both win, whatever the app does. One calendar per business for now.
--
-- Website visitors never touch these tables. The server calls the site_* and booking_manage_*
-- functions below with the service-role key; they check the site is live, the time is really
-- free and within booking hours, and rate-limit by visitor.

create extension if not exists btree_gist with schema extensions;

create type public.appointment_status as enum ('scheduled', 'completed', 'cancelled', 'no_show');
alter type public.activity_type add value if not exists 'appointment';

-- ---------------------------------------------------------------- settings
create table public.booking_settings (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  slot_interval_min integer not null default 30 check (slot_interval_min in (10, 15, 20, 30, 45, 60, 90, 120)),
  min_notice_min integer not null default 120 check (min_notice_min between 0 and 20160),
  max_days_ahead integer not null default 60 check (max_days_ahead between 1 and 365),
  cancel_notice_min integer not null default 1440 check (cancel_notice_min between 0 and 20160),
  updated_at timestamptz not null default now()
);
create trigger booking_settings_updated_at before update on public.booking_settings
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------- services
create table public.services (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text check (description is null or char_length(description) <= 1000),
  duration_min integer not null default 60 check (duration_min between 5 and 1440),
  buffer_before_min integer not null default 0 check (buffer_before_min between 0 and 240),
  buffer_after_min integer not null default 0 check (buffer_after_min between 0 and 240),
  price_cents integer check (price_cents is null or price_cents between 0 and 100000000),
  is_bookable boolean not null default true,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id)
);
create index services_tenant_idx on public.services (tenant_id, position);
create trigger services_updated_at before update on public.services
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------- hours + blocked dates
-- weekday is ISO: 1 = Monday ... 7 = Sunday. A day can have more than one window.
create table public.availability_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index availability_rules_tenant_idx on public.availability_rules (tenant_id, weekday);

create table public.availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  reason text check (reason is null or char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on - starts_on <= 366)
);
create index availability_exceptions_tenant_idx on public.availability_exceptions (tenant_id, ends_on);

-- ---------------------------------------------------------------- appointments
create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  contact_id uuid not null,
  lead_id uuid,
  service_id uuid,
  service_name text not null check (char_length(trim(service_name)) between 1 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  buffer_before_min integer not null default 0 check (buffer_before_min between 0 and 240),
  buffer_after_min integer not null default 0 check (buffer_after_min between 0 and 240),
  -- Set by a trigger from the times and buffers; never written by the app.
  blocked tstzrange not null,
  status public.appointment_status not null default 'scheduled',
  source text not null default 'manual' check (source in ('manual', 'website')),
  site_id uuid,
  address text check (address is null or char_length(address) <= 300),
  notes text check (notes is null or char_length(notes) <= 5000),
  customer_notes text check (customer_notes is null or char_length(customer_notes) <= 2000),
  sms_opt_in boolean not null default false,
  assigned_to uuid references public.profiles (id) on delete set null,
  -- sha256 of the secret in the customer's "change or cancel" link. The secret itself is never stored.
  manage_token_hash text unique check (manage_token_hash is null or manage_token_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text check (ip_hash is null or char_length(ip_hash) <= 128),
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id),
  check (ends_at > starts_at and ends_at - starts_at <= interval '24 hours'),
  foreign key (contact_id, tenant_id) references public.contacts (id, tenant_id) on delete cascade,
  foreign key (lead_id, tenant_id) references public.leads (id, tenant_id) on delete set null (lead_id),
  foreign key (service_id, tenant_id) references public.services (id, tenant_id) on delete set null (service_id),
  foreign key (site_id, tenant_id) references public.sites (id, tenant_id) on delete set null (site_id),
  constraint appointments_no_overlap exclude using gist (tenant_id with =, blocked with &&) where (status = 'scheduled')
);
create index appointments_tenant_starts_idx on public.appointments (tenant_id, starts_at);
create index appointments_contact_idx on public.appointments (contact_id, starts_at desc);
create index appointments_lead_idx on public.appointments (lead_id);
create index appointments_service_idx on public.appointments (service_id);
create index appointments_site_idx on public.appointments (site_id, ip_hash, created_at desc);
create index appointments_assigned_idx on public.appointments (assigned_to);
create index appointments_created_by_idx on public.appointments (created_by);
create trigger appointments_updated_at before update on public.appointments
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------- RLS + grants
alter table public.booking_settings enable row level security;
alter table public.booking_settings force row level security;
alter table public.services enable row level security;
alter table public.services force row level security;
alter table public.availability_rules enable row level security;
alter table public.availability_rules force row level security;
alter table public.availability_exceptions enable row level security;
alter table public.availability_exceptions force row level security;
alter table public.appointments enable row level security;
alter table public.appointments force row level security;

revoke all on public.booking_settings, public.services, public.availability_rules,
  public.availability_exceptions, public.appointments from anon, authenticated;

-- Settings, services, hours and blocked dates: everyone in the business reads; admins change.
grant select on public.booking_settings to authenticated;
grant insert (tenant_id, slot_interval_min, min_notice_min, max_days_ahead, cancel_notice_min) on public.booking_settings to authenticated;
grant update (slot_interval_min, min_notice_min, max_days_ahead, cancel_notice_min) on public.booking_settings to authenticated;
create policy booking_settings_select on public.booking_settings for select to authenticated using (app.can_read(tenant_id));
create policy booking_settings_insert on public.booking_settings for insert to authenticated with check (app.can_write(tenant_id, 'admin'));
create policy booking_settings_update on public.booking_settings for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));

grant select, delete on public.services to authenticated;
grant insert (tenant_id, name, description, duration_min, buffer_before_min, buffer_after_min, price_cents, is_bookable, position)
  on public.services to authenticated;
grant update (name, description, duration_min, buffer_before_min, buffer_after_min, price_cents, is_bookable, position)
  on public.services to authenticated;
create policy services_select on public.services for select to authenticated using (app.can_read(tenant_id));
create policy services_insert on public.services for insert to authenticated with check (app.can_write(tenant_id, 'admin'));
create policy services_update on public.services for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));
create policy services_delete on public.services for delete to authenticated using (app.can_write(tenant_id, 'admin'));

grant select, delete on public.availability_rules, public.availability_exceptions to authenticated;
grant insert (tenant_id, weekday, start_time, end_time) on public.availability_rules to authenticated;
grant insert (tenant_id, starts_on, ends_on, reason) on public.availability_exceptions to authenticated;
create policy availability_rules_select on public.availability_rules for select to authenticated using (app.can_read(tenant_id));
create policy availability_rules_insert on public.availability_rules for insert to authenticated with check (app.can_write(tenant_id, 'admin'));
create policy availability_rules_delete on public.availability_rules for delete to authenticated using (app.can_write(tenant_id, 'admin'));
create policy availability_exceptions_select on public.availability_exceptions for select to authenticated using (app.can_read(tenant_id));
create policy availability_exceptions_insert on public.availability_exceptions for insert to authenticated with check (app.can_write(tenant_id, 'admin'));
create policy availability_exceptions_delete on public.availability_exceptions for delete to authenticated using (app.can_write(tenant_id, 'admin'));

-- Appointments: staff+ book, reschedule and update; admins delete. The customer's link
-- secret and the visitor fingerprint are not readable by anyone in the dashboard.
grant select (id, tenant_id, contact_id, lead_id, service_id, service_name, starts_at, ends_at, buffer_before_min,
  buffer_after_min, status, source, site_id, address, notes, customer_notes, sms_opt_in, assigned_to,
  cancelled_at, cancel_reason, created_by, created_at, updated_at) on public.appointments to authenticated;
grant delete on public.appointments to authenticated;
grant insert (tenant_id, contact_id, lead_id, service_id, service_name, starts_at, ends_at, address, notes, sms_opt_in, assigned_to)
  on public.appointments to authenticated;
grant update (lead_id, service_id, service_name, starts_at, ends_at, status, address, notes, sms_opt_in, assigned_to, cancel_reason)
  on public.appointments to authenticated;
create policy appointments_select on public.appointments for select to authenticated using (app.can_read(tenant_id));
create policy appointments_insert on public.appointments for insert to authenticated with check (app.can_write(tenant_id, 'staff'));
create policy appointments_update on public.appointments for update to authenticated
  using (app.can_write(tenant_id, 'staff')) with check (app.can_write(tenant_id, 'staff'));
create policy appointments_delete on public.appointments for delete to authenticated using (app.can_write(tenant_id, 'admin'));

-- ---------------------------------------------------------------- automatic fields
-- Fills the service name, buffers and end time from the service, works out the blocked
-- time, and keeps cancelled_at in step with the status.
create function app.booking_prepare() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.services;
begin
  if new.service_id is not null and (tg_op = 'INSERT' or new.service_id is distinct from old.service_id) then
    select * into s from public.services where id = new.service_id and tenant_id = new.tenant_id;
    if s.id is null then raise exception 'service not found' using errcode = '23503'; end if;
    if tg_op = 'INSERT' or new.service_name is not distinct from old.service_name then
      new.service_name := s.name;
    end if;
    new.buffer_before_min := s.buffer_before_min;
    new.buffer_after_min := s.buffer_after_min;
    if new.ends_at is null then
      new.ends_at := new.starts_at + make_interval(mins => s.duration_min);
    end if;
  end if;
  if new.ends_at is null then
    new.ends_at := new.starts_at + interval '1 hour';
  end if;
  new.blocked := tstzrange(new.starts_at - make_interval(mins => new.buffer_before_min),
                           new.ends_at + make_interval(mins => new.buffer_after_min), '[)');
  if new.status = 'cancelled' then
    if tg_op = 'INSERT' or old.status <> 'cancelled' then new.cancelled_at := now(); end if;
  else
    new.cancelled_at := null;
    new.cancel_reason := null;
  end if;
  return new;
end $$;
create trigger appointments_prepare before insert or update on public.appointments
  for each row execute function app.booking_prepare();
create trigger appointments_stamp before insert on public.appointments
  for each row execute function app.crm_stamp_actor();
create trigger appointments_check_assignee before insert or update of assigned_to on public.appointments
  for each row execute function app.crm_check_assignee();

-- The customer's timeline records each booking, change and cancellation.
create function app.booking_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ev text;
begin
  if tg_op = 'INSERT' then
    ev := 'booked';
  elsif new.status is distinct from old.status then
    ev := case new.status when 'scheduled' then 'restored' else new.status::text end;
  elsif new.starts_at is distinct from old.starts_at then
    ev := 'rescheduled';
  else
    return null;
  end if;
  insert into public.activities (tenant_id, contact_id, lead_id, type, body, meta, actor_id)
  values (new.tenant_id, new.contact_id, new.lead_id, 'appointment', new.service_name,
          jsonb_strip_nulls(jsonb_build_object(
            'event', ev, 'appointment_id', new.id, 'starts_at', new.starts_at, 'source', new.source,
            'from', case when ev = 'rescheduled' then old.starts_at end,
            'reason', case when ev = 'cancelled' then new.cancel_reason end)),
          auth.uid());
  return null;
end $$;
create trigger appointments_events after insert or update of status, starts_at on public.appointments
  for each row execute function app.booking_events();

-- ---------------------------------------------------------------- free times
-- Start times a service can be booked at, from p_from for p_days days (at most 31): inside
-- booking hours, not on a blocked date, after the minimum notice, within the booking window,
-- and not overlapping another scheduled appointment (buffers included). p_ignore leaves one
-- appointment out, for rescheduling it.
create function app.booking_free_slots(p_tenant uuid, p_service uuid, p_from date, p_days integer, p_ignore uuid default null)
returns setof timestamptz
language sql stable security definer set search_path = '' as $$
  with cfg as (
    select t.timezone as tz,
           coalesce(b.slot_interval_min, 30) as step,
           coalesce(b.min_notice_min, 120) as notice,
           coalesce(b.max_days_ahead, 60) as ahead
    from public.tenants t left join public.booking_settings b on b.tenant_id = t.id
    where t.id = p_tenant
  ),
  svc as (
    select duration_min, buffer_before_min, buffer_after_min from public.services
    where id = p_service and tenant_id = p_tenant and is_bookable
  ),
  days as (
    select (p_from + i)::date as d from generate_series(0, least(greatest(coalesce(p_days, 1), 1), 31) - 1) as i
  ),
  windows as (
    select ((days.d + r.start_time) at time zone cfg.tz) as ws,
           ((days.d + r.end_time) at time zone cfg.tz) as we
    from days
    cross join cfg
    join public.availability_rules r on r.tenant_id = p_tenant and r.weekday = extract(isodow from days.d)
    where not exists (select 1 from public.availability_exceptions x
                      where x.tenant_id = p_tenant and days.d between x.starts_on and x.ends_on)
  ),
  candidates as (
    select distinct g as s
    from windows cross join cfg cross join svc,
         generate_series(windows.ws, windows.we - make_interval(mins => svc.duration_min), make_interval(mins => cfg.step)) as g
  )
  select c.s from candidates c cross join cfg cross join svc
  where c.s >= now() + make_interval(mins => cfg.notice)
    and c.s < now() + make_interval(days => cfg.ahead)
    and not exists (
      select 1 from public.appointments a
      where a.tenant_id = p_tenant and a.status = 'scheduled' and a.id is distinct from p_ignore
        and a.blocked && tstzrange(c.s - make_interval(mins => svc.buffer_before_min),
                                   c.s + make_interval(mins => svc.duration_min + svc.buffer_after_min), '[)'))
  order by c.s
$$;

-- For the dashboard: open times, for anyone in the business.
create function public.booking_slots(p_tenant uuid, p_service uuid, p_from date, p_days integer)
returns setof timestamptz
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_read(p_tenant) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query select * from app.booking_free_slots(p_tenant, p_service, p_from, p_days);
end $$;

-- ---------------------------------------------------------------- website booking
create function app.booking_live_site(p_site uuid) returns public.sites
language plpgsql stable security definer set search_path = '' as $$
declare s public.sites;
begin
  select si.* into s from public.sites si
    join public.tenants t on t.id = si.tenant_id and t.status = 'active'
    where si.id = p_site and si.status = 'live';
  if s.id is null then raise exception 'site not accepting bookings' using errcode = 'P0002'; end if;
  return s;
end $$;

-- What the booking widget shows: bookable services and the business's time zone.
create function public.site_booking_options(p_site uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sites;
begin
  s := app.booking_live_site(p_site);
  return jsonb_build_object(
    'timezone', (select timezone from public.tenants where id = s.tenant_id),
    'max_days_ahead', coalesce((select max_days_ahead from public.booking_settings where tenant_id = s.tenant_id), 60),
    'has_hours', exists (select 1 from public.availability_rules where tenant_id = s.tenant_id),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'description', v.description,
                                          'duration_min', v.duration_min, 'price_cents', v.price_cents)
                       order by v.position, v.name)
      from public.services v where v.tenant_id = s.tenant_id and v.is_bookable), '[]'::jsonb));
end $$;

create function public.site_booking_slots(p_site uuid, p_service uuid, p_from date, p_days integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sites;
begin
  s := app.booking_live_site(p_site);
  return coalesce((select jsonb_agg(x order by x) from app.booking_free_slots(s.tenant_id, p_service, p_from, p_days) as x), '[]'::jsonb);
end $$;

-- Puts a website lead in the pipeline's "Booked" stage when there is one and the lead is
-- still earlier in the pipeline.
create function app.booking_move_lead_to_booked(p_lead uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare cur public.pipeline_stages; booked public.pipeline_stages;
begin
  select st.* into cur from public.leads l join public.pipeline_stages st on st.id = l.stage_id where l.id = p_lead;
  if cur.id is null or cur.kind <> 'open' then return; end if;
  select * into booked from public.pipeline_stages
    where pipeline_id = cur.pipeline_id and kind = 'open' and lower(trim(name)) = 'booked'
    order by position limit 1;
  if booked.id is not null and booked.position > cur.position then
    update public.leads set stage_id = booked.id,
      position = coalesce((select min(position) - 1 from public.leads where stage_id = booked.id), 0)
    where id = p_lead;
  end if;
end $$;

create function public.site_book(
  p_site uuid,
  p_service uuid,
  p_starts_at timestamptz,
  p_name text,
  p_email text,
  p_phone text,
  p_address text,
  p_notes text,
  p_sms_opt_in boolean,
  p_token_hash text,
  p_ip_hash text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.sites;
  t public.tenants;
  v public.services;
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_name text := left(nullif(trim(coalesce(p_name, '')), ''), 160);
  v_address text := left(nullif(trim(coalesce(p_address, '')), ''), 300);
  v_notes text := left(nullif(trim(coalesce(p_notes, '')), ''), 2000);
  v_contact uuid;
  v_new_contact boolean := false;
  v_lead uuid;
  v_stage public.pipeline_stages;
  v_appt public.appointments;
  v_recent int;
begin
  s := app.booking_live_site(p_site);
  select * into t from public.tenants where id = s.tenant_id;
  select * into v from public.services where id = p_service and tenant_id = s.tenant_id and is_bookable;
  if v.id is null then raise exception 'service not bookable' using errcode = 'P0002'; end if;

  if v_name is null then raise exception 'name required' using errcode = '22023'; end if;
  if v_phone is null then raise exception 'phone required' using errcode = '22023'; end if;
  if v_phone !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'invalid phone' using errcode = '22023'; end if;
  if v_email is not null and (v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 254) then
    raise exception 'invalid email' using errcode = '22023';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;

  -- Rate limits: 5 bookings per visitor per site per hour, 100 website bookings per business per day.
  if p_ip_hash is not null then
    select count(*) into v_recent from public.appointments
      where site_id = s.id and ip_hash = p_ip_hash and created_at > now() - interval '1 hour';
    if v_recent >= 5 then raise exception 'too many bookings' using errcode = '54000'; end if;
  end if;
  select count(*) into v_recent from public.appointments
    where tenant_id = s.tenant_id and source = 'website' and created_at > now() - interval '1 day';
  if v_recent >= 100 then raise exception 'too many bookings' using errcode = '54000'; end if;

  -- The time must be one we'd offer right now.
  if not exists (select 1 from app.booking_free_slots(s.tenant_id, v.id, (p_starts_at at time zone t.timezone)::date, 1) as x
                 where x = p_starts_at) then
    raise exception 'slot taken' using errcode = 'P0001';
  end if;

  -- Same person? Match on email first, then phone.
  if v_email is not null then
    select id into v_contact from public.contacts where tenant_id = s.tenant_id and email = v_email;
  end if;
  if v_contact is null then
    select id into v_contact from public.contacts where tenant_id = s.tenant_id and phone = v_phone;
  end if;
  if v_contact is null then
    insert into public.contacts (tenant_id, name, email, phone, address, source)
      values (s.tenant_id, v_name, v_email, v_phone, v_address, 'website')
      returning id into v_contact;
    v_new_contact := true;
  else
    update public.contacts c set
      email = coalesce(c.email, case when v_email is not null and not exists (
        select 1 from public.contacts o where o.tenant_id = s.tenant_id and o.email = v_email) then v_email end),
      phone = coalesce(c.phone, case when not exists (
        select 1 from public.contacts o where o.tenant_id = s.tenant_id and o.phone = v_phone) then v_phone end),
      address = coalesce(c.address, v_address)
    where c.id = v_contact;
  end if;

  -- Link the request they already have open (last 30 days), or open a new one.
  select l.id into v_lead from public.leads l
    join public.pipeline_stages st on st.id = l.stage_id and st.kind = 'open'
    where l.tenant_id = s.tenant_id and l.contact_id = v_contact and l.created_at > now() - interval '30 days'
    order by l.created_at desc limit 1;
  if v_lead is null then
    select st.* into v_stage from public.pipelines p
      join public.pipeline_stages st on st.pipeline_id = p.id and st.kind = 'open'
      where p.tenant_id = s.tenant_id and p.is_default
      order by st.position, st.created_at limit 1;
    if v_stage.id is not null then
      insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title, service, source, source_page, position)
        values (s.tenant_id, v_contact, v_stage.pipeline_id, v_stage.id, v.name, v.name, 'website', 'Online booking',
                coalesce((select min(position) - 1 from public.leads where stage_id = v_stage.id), 0))
        returning id into v_lead;
    end if;
  end if;

  begin
    insert into public.appointments (tenant_id, contact_id, lead_id, service_id, starts_at, source, site_id,
                                     address, customer_notes, sms_opt_in, manage_token_hash, ip_hash)
      values (s.tenant_id, v_contact, v_lead, v.id, p_starts_at, 'website', s.id,
              v_address, v_notes, coalesce(p_sms_opt_in, false), p_token_hash, p_ip_hash)
      returning * into v_appt;
  exception when exclusion_violation then
    raise exception 'slot taken' using errcode = 'P0001';
  end;

  if v_lead is not null then perform app.booking_move_lead_to_booked(v_lead); end if;

  return jsonb_build_object(
    'appointment_id', v_appt.id,
    'tenant_id', t.id,
    'tenant_slug', t.slug,
    'business_name', t.name,
    'site_name', s.name,
    'site_slug', s.slug,
    -- Only a domain that is working, so texted links never point at a broken address.
    'primary_domain', (select d.hostname from public.domains d where d.site_id = s.id and d.is_primary and d.status = 'active'),
    'timezone', t.timezone,
    'service_name', v_appt.service_name,
    'starts_at', v_appt.starts_at,
    'ends_at', v_appt.ends_at,
    'contact_id', v_contact,
    'lead_id', v_lead,
    'new_contact', v_new_contact,
    'customer_phone', v_phone,
    'sms_opt_in', v_appt.sms_opt_in,
    'business_phone', (select phone from public.business_profiles where tenant_id = t.id),
    'notify', coalesce((select jsonb_agg(pr.email order by pr.email) from public.tenant_members m
                          join public.profiles pr on pr.id = m.user_id
                          where m.tenant_id = t.id and m.role = 'owner'), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- customer's change/cancel link
create function app.booking_by_token(p_token_hash text) returns public.appointments
language plpgsql stable security definer set search_path = '' as $$
declare a public.appointments;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'not found' using errcode = 'P0002'; end if;
  select * into a from public.appointments where manage_token_hash = p_token_hash;
  if a.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  return a;
end $$;

-- Whether the customer may still change it: scheduled, and not too close to the start.
create function app.booking_changeable(a public.appointments) returns boolean
language sql stable security definer set search_path = '' as $$
  select a.status = 'scheduled'
     and a.starts_at - make_interval(mins => coalesce((select cancel_notice_min from public.booking_settings
                                                         where tenant_id = a.tenant_id), 1440)) > now()
     and exists (select 1 from public.tenants t where t.id = a.tenant_id and t.status = 'active')
$$;

create function public.booking_manage_get(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.appointments; t public.tenants;
begin
  a := app.booking_by_token(p_token_hash);
  select * into t from public.tenants where id = a.tenant_id;
  return jsonb_build_object(
    'appointment_id', a.id,
    'site_id', a.site_id,
    'service_id', a.service_id,
    'service_name', a.service_name,
    'starts_at', a.starts_at,
    'ends_at', a.ends_at,
    'status', a.status,
    'timezone', t.timezone,
    'business_name', t.name,
    'business_phone', (select phone from public.business_profiles where tenant_id = t.id),
    'customer_name', (select name from public.contacts where id = a.contact_id),
    'cancel_notice_min', coalesce((select cancel_notice_min from public.booking_settings where tenant_id = t.id), 1440),
    'can_change', app.booking_changeable(a),
    'can_reschedule', app.booking_changeable(a) and exists (
      select 1 from public.services v where v.id = a.service_id and v.is_bookable));
end $$;

create function public.booking_manage_slots(p_token_hash text, p_from date, p_days integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.appointments;
begin
  a := app.booking_by_token(p_token_hash);
  if not app.booking_changeable(a) or a.service_id is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x) from app.booking_free_slots(a.tenant_id, a.service_id, p_from, p_days, a.id) as x), '[]'::jsonb);
end $$;

create function public.booking_manage_cancel(p_token_hash text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.appointments;
begin
  a := app.booking_by_token(p_token_hash);
  if not app.booking_changeable(a) then raise exception 'too late to change' using errcode = 'P0001'; end if;
  update public.appointments set status = 'cancelled',
    cancel_reason = coalesce(left(nullif(trim(coalesce(p_reason, '')), ''), 500), 'Cancelled by the customer')
    where id = a.id returning * into a;
  return jsonb_build_object('appointment_id', a.id, 'tenant_id', a.tenant_id, 'status', a.status);
end $$;

create function public.booking_manage_reschedule(p_token_hash text, p_starts_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.appointments; v public.services; tz text;
begin
  a := app.booking_by_token(p_token_hash);
  if not app.booking_changeable(a) then raise exception 'too late to change' using errcode = 'P0001'; end if;
  select * into v from public.services where id = a.service_id and tenant_id = a.tenant_id and is_bookable;
  if v.id is null then raise exception 'service not bookable' using errcode = 'P0002'; end if;
  select timezone into tz from public.tenants where id = a.tenant_id;
  if not exists (select 1 from app.booking_free_slots(a.tenant_id, v.id, (p_starts_at at time zone tz)::date, 1, a.id) as x
                 where x = p_starts_at) then
    raise exception 'slot taken' using errcode = 'P0001';
  end if;
  begin
    update public.appointments set starts_at = p_starts_at, ends_at = p_starts_at + make_interval(mins => v.duration_min)
      where id = a.id returning * into a;
  exception when exclusion_violation then
    raise exception 'slot taken' using errcode = 'P0001';
  end;
  return jsonb_build_object('appointment_id', a.id, 'tenant_id', a.tenant_id, 'starts_at', a.starts_at, 'ends_at', a.ends_at);
end $$;

-- ---------------------------------------------------------------- existing businesses
-- Booking hours start as the opening hours already saved in business settings.
insert into public.availability_rules (tenant_id, weekday, start_time, end_time)
select tenant_id, weekday, start_time, end_time from (
  select bp.tenant_id, d.n as weekday,
         case when bp.hours -> d.k ->> 'open' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then (bp.hours -> d.k ->> 'open')::time end as start_time,
         case when bp.hours -> d.k ->> 'close' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then (bp.hours -> d.k ->> 'close')::time end as end_time
  from public.business_profiles bp
  cross join (values ('mon', 1), ('tue', 2), ('wed', 3), ('thu', 4), ('fri', 5), ('sat', 6), ('sun', 7)) as d(k, n)
  where jsonb_typeof(bp.hours -> d.k) = 'object'
) h
where start_time is not null and end_time is not null and end_time > start_time;

-- ---------------------------------------------------------------- function access
revoke all on function app.booking_prepare(), app.booking_events(),
  app.booking_free_slots(uuid, uuid, date, integer, uuid), app.booking_live_site(uuid),
  app.booking_move_lead_to_booked(uuid), app.booking_by_token(text), app.booking_changeable(public.appointments) from public;

revoke all on function public.booking_slots(uuid, uuid, date, integer) from public, anon;
grant execute on function public.booking_slots(uuid, uuid, date, integer) to authenticated;

revoke all on function public.site_booking_options(uuid), public.site_booking_slots(uuid, uuid, date, integer),
  public.site_book(uuid, uuid, timestamptz, text, text, text, text, text, boolean, text, text),
  public.booking_manage_get(text), public.booking_manage_slots(text, date, integer),
  public.booking_manage_cancel(text, text), public.booking_manage_reschedule(text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.site_booking_options(uuid), public.site_booking_slots(uuid, uuid, date, integer),
  public.site_book(uuid, uuid, timestamptz, text, text, text, text, text, boolean, text, text),
  public.booking_manage_get(text), public.booking_manage_slots(text, date, integer),
  public.booking_manage_cancel(text, text), public.booking_manage_reschedule(text, timestamptz)
  to service_role;
