-- Demo data: one sample business that platform admins can load, reset and remove from /admin/demo.
--
--   * tenants.is_demo marks the demo business. At most one exists. Nothing else on the platform
--     can set the flag (it has no column grant), so real businesses can never be wiped by it.
--   * admin_demo_load(payload) builds the whole business in one transaction: it removes the old
--     demo business (if any), creates a new one, makes the caller its owner, and inserts the
--     payload's website, CRM, booking, texts, automations and AI rows. Every row gets the new
--     demo tenant's id from here, never from the payload, and the composite foreign keys keep
--     every reference inside it. The app builds the payload (src/server/demo/data.ts).
--   * admin_demo_remove() deletes the demo business and everything in it (cascade).
--   * Both need a platform admin signed in with two-step (app.is_platform_admin() checks aal2)
--     and are written to the audit log.
--
-- The payload uses placeholders that are swapped for real ids here: "@me" (the caller),
-- "@pipeline" (the default pipeline) and "@stage:<name>" (a stage of it).

alter table public.tenants add column is_demo boolean not null default false;
create unique index tenants_one_demo on public.tenants (is_demo) where is_demo;

-- Seeding writes past dates. While app.demo_seeding is on (only inside admin_demo_load),
-- updated_at keeps the value written instead of becoming now().
create or replace function app.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_setting('app.demo_seeding', true) = 'on' then
    return new;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- remove
-- Deletes the demo business. The AI credit ledger is append-only for real businesses; the
-- demo's rows are cleared first so the cascade (which nulls ledger links) can't trip that guard.
create function app.demo_delete() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tenants;
begin
  select * into t from public.tenants where is_demo for update;
  if not found then return null; end if;
  delete from public.ai_credit_ledger where tenant_id = t.id;
  delete from public.tenants where id = t.id and is_demo;
  return jsonb_build_object('id', t.id, 'name', t.name, 'slug', t.slug);
end $$;
revoke all on function app.demo_delete() from public;

create function public.admin_demo_remove() returns boolean
language plpgsql security definer set search_path = '' as $$
declare gone jsonb;
begin
  if not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  gone := app.demo_delete();
  if gone is null then return false; end if;
  perform app.audit('demo.removed', null, 'tenant', gone ->> 'id', gone);
  return true;
end $$;
revoke all on function public.admin_demo_remove() from public, anon;
grant execute on function public.admin_demo_remove() to authenticated;

-- ---------------------------------------------------------------- load (or reset)
create function public.admin_demo_load(p_data jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  tid uuid;
  pid uuid;
  sid uuid;
  st record;
  d text;
  old jsonb;
  v_from timestamptz;
  v_to timestamptz;
  days integer;
begin
  if me is null or not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) <> 'object' or jsonb_typeof(p_data -> 'tenant') <> 'object' then
    raise exception 'invalid demo data' using errcode = '22023';
  end if;
  if exists (select 1 from public.tenants where slug = p_data #>> '{tenant,slug}' and not is_demo) then
    raise exception 'The demo address "%" is already used by a real business.', p_data #>> '{tenant,slug}' using errcode = '23505';
  end if;
  if exists (select 1 from public.sites s join public.tenants t on t.id = s.tenant_id
             where s.slug = p_data #>> '{site,slug}' and not t.is_demo) then
    raise exception 'The demo website address "%" is already used by a real business.', p_data #>> '{site,slug}' using errcode = '23505';
  end if;

  old := app.demo_delete();
  perform set_config('app.demo_seeding', 'on', true);

  -- The business. Its triggers add the default pipeline, AI wallet and AI settings.
  insert into public.tenants (name, slug, industry, timezone, created_by, is_demo)
  values (p_data #>> '{tenant,name}', p_data #>> '{tenant,slug}', p_data #>> '{tenant,industry}',
          coalesce(p_data #>> '{tenant,timezone}', 'America/Boise'), me, true)
  returning id into tid;
  insert into public.tenant_members (tenant_id, user_id, role) values (tid, me, 'owner');

  -- Swap the placeholders for this business's ids.
  pid := app.crm_create_default_pipeline(tid);
  d := replace(replace(p_data::text, '"@me"', to_jsonb(me::text)::text), '"@pipeline"', to_jsonb(pid::text)::text);
  for st in select id, name from public.pipeline_stages where pipeline_id = pid loop
    d := replace(d, to_jsonb('@stage:' || st.name)::text, to_jsonb(st.id::text)::text);
  end loop;
  p_data := d::jsonb;

  insert into public.business_profiles (tenant_id, legal_name, phone, email, website_url, address_line1, city, region,
    postal_code, service_area, hours, social, review_url)
  select tid, x.legal_name, x.phone, x.email, x.website_url, x.address_line1, x.city, x.region, x.postal_code,
         coalesce(x.service_area, '{}'), coalesce(x.hours, '{}'), coalesce(x.social, '{}'), x.review_url
  from jsonb_to_record(p_data -> 'profile') as x(legal_name text, phone text, email text, website_url text,
    address_line1 text, city text, region text, postal_code text, service_area text[], hours jsonb, social jsonb, review_url text)
  on conflict (tenant_id) do update set legal_name = excluded.legal_name, phone = excluded.phone, email = excluded.email,
    website_url = excluded.website_url, address_line1 = excluded.address_line1, city = excluded.city,
    region = excluded.region, postal_code = excluded.postal_code, service_area = excluded.service_area,
    hours = excluded.hours, social = excluded.social, review_url = excluded.review_url;

  -- Website: one site, its pages, then publish.
  insert into public.sites (id, tenant_id, name, slug, theme, settings, created_by)
  select x.id, tid, x.name, x.slug, coalesce(x.theme, '{}'), coalesce(x.settings, '{}'), me
  from jsonb_to_record(p_data -> 'site') as x(id uuid, name text, slug text, theme jsonb, settings jsonb)
  returning id into sid;
  insert into public.pages (id, tenant_id, site_id, path, title, seo, noindex, show_in_nav, position, sections)
  select x.id, tid, sid, x.path, x.title, coalesce(x.seo, '{}'), coalesce(x.noindex, false), coalesce(x.show_in_nav, true),
         coalesce(x.position, 0), coalesce(x.sections, '[]')
  from jsonb_to_recordset(coalesce(p_data -> 'pages', '[]')) as x(id uuid, path text, title text, seo jsonb, noindex boolean,
    show_in_nav boolean, position integer, sections jsonb);
  perform public.publish_site(sid);

  -- Booking setup.
  insert into public.booking_settings (tenant_id, slot_interval_min, min_notice_min, max_days_ahead, cancel_notice_min)
  select tid, coalesce(x.slot_interval_min, 30), coalesce(x.min_notice_min, 120), coalesce(x.max_days_ahead, 60), coalesce(x.cancel_notice_min, 1440)
  from jsonb_to_record(coalesce(p_data -> 'booking_settings', '{}')) as x(slot_interval_min integer, min_notice_min integer,
    max_days_ahead integer, cancel_notice_min integer);
  insert into public.services (id, tenant_id, name, description, duration_min, buffer_before_min, buffer_after_min, price_cents, is_bookable, position)
  select x.id, tid, x.name, x.description, x.duration_min, coalesce(x.buffer_before_min, 0), coalesce(x.buffer_after_min, 0),
         x.price_cents, coalesce(x.is_bookable, true), coalesce(x.position, 0)
  from jsonb_to_recordset(coalesce(p_data -> 'services', '[]')) as x(id uuid, name text, description text, duration_min integer,
    buffer_before_min integer, buffer_after_min integer, price_cents integer, is_bookable boolean, position double precision);
  insert into public.availability_rules (tenant_id, weekday, start_time, end_time)
  select tid, x.weekday, x.start_time, x.end_time
  from jsonb_to_recordset(coalesce(p_data -> 'availability_rules', '[]')) as x(weekday smallint, start_time time, end_time time);
  insert into public.availability_exceptions (tenant_id, starts_on, ends_on, reason)
  select tid, x.starts_on, x.ends_on, x.reason
  from jsonb_to_recordset(coalesce(p_data -> 'availability_exceptions', '[]')) as x(starts_on date, ends_on date, reason text);

  -- CRM.
  insert into public.contacts (id, tenant_id, name, email, phone, address, source, tags, created_at, updated_at)
  select x.id, tid, x.name, x.email, x.phone, x.address, coalesce(x.source, 'manual'), coalesce(x.tags, '{}'),
         x.created_at, x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'contacts', '[]')) as x(id uuid, name text, email text, phone text, address text,
    source text, tags text[], created_at timestamptz);

  insert into public.leads (id, tenant_id, contact_id, pipeline_id, stage_id, title, service, value_cents, source, source_page,
    utm, assigned_to, position, created_at, updated_at)
  select x.id, tid, x.contact_id, pid, x.stage_id, x.title, x.service, x.value_cents, coalesce(x.source, 'manual'), x.source_page,
         coalesce(x.utm, '{}'), x.assigned_to, coalesce(x.position, 0), x.created_at, coalesce(x.updated_at, x.created_at)
  from jsonb_to_recordset(coalesce(p_data -> 'leads', '[]')) as x(id uuid, contact_id uuid, stage_id uuid, title text, service text,
    value_cents integer, source text, source_page text, utm jsonb, assigned_to uuid, position double precision,
    created_at timestamptz, updated_at timestamptz);
  -- The lead trigger stamped "created" entries and closed dates with now(): move them back.
  update public.activities a set created_at = l.created_at, meta = a.meta || jsonb_build_object('stage', 'New lead')
    from public.leads l where a.lead_id = l.id and a.tenant_id = tid and a.type = 'created';
  update public.leads l set closed_at = x.closed_at
    from jsonb_to_recordset(coalesce(p_data -> 'leads', '[]')) as x(id uuid, closed_at timestamptz)
    where l.id = x.id and l.tenant_id = tid and l.closed_at is not null and x.closed_at is not null;

  insert into public.activities (tenant_id, contact_id, lead_id, type, body, meta, actor_id, created_at)
  select tid, x.contact_id, x.lead_id, x.type, x.body, coalesce(x.meta, '{}'), me, x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'activities', '[]')) as x(contact_id uuid, lead_id uuid, type public.activity_type,
    body text, meta jsonb, created_at timestamptz);

  insert into public.tasks (tenant_id, contact_id, lead_id, title, due_at, assigned_to, done_at, created_at)
  select tid, x.contact_id, x.lead_id, x.title, x.due_at, x.assigned_to, x.done_at, x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'tasks', '[]')) as x(contact_id uuid, lead_id uuid, title text, due_at timestamptz,
    assigned_to uuid, done_at timestamptz, created_at timestamptz);

  -- Appointments. The booking trigger fills service names, buffers and end times.
  insert into public.appointments (id, tenant_id, contact_id, lead_id, service_id, service_name, starts_at, ends_at, status, source,
    site_id, address, notes, customer_notes, sms_opt_in, assigned_to, cancel_reason, reminder_sent_at, created_at, updated_at)
  select x.id, tid, x.contact_id, x.lead_id, x.service_id, coalesce(x.service_name, 'Appointment'), x.starts_at, x.ends_at,
         coalesce(x.status, 'scheduled'), coalesce(x.source, 'manual'), case when x.source = 'website' then sid end,
         x.address, x.notes, x.customer_notes, coalesce(x.sms_opt_in, false), x.assigned_to, x.cancel_reason, x.reminder_sent_at,
         x.created_at, x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'appointments', '[]')) as x(id uuid, contact_id uuid, lead_id uuid, service_id uuid,
    service_name text, starts_at timestamptz, ends_at timestamptz, status public.appointment_status, source text, address text,
    notes text, customer_notes text, sms_opt_in boolean, assigned_to uuid, cancel_reason text, reminder_sent_at timestamptz,
    created_at timestamptz);
  update public.activities a set created_at = ap.created_at
    from public.appointments ap
    where a.tenant_id = tid and a.type = 'appointment' and (a.meta ->> 'appointment_id')::uuid = ap.id;
  update public.appointments set cancelled_at = updated_at where tenant_id = tid and status = 'cancelled';

  -- Website form messages.
  insert into public.form_submissions (tenant_id, site_id, contact_id, lead_id, page, payload, created_at)
  select tid, sid, x.contact_id, x.lead_id, x.page, coalesce(x.payload, '{}'), x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'form_submissions', '[]')) as x(contact_id uuid, lead_id uuid, page text,
    payload jsonb, created_at timestamptz);

  -- Text messages. No texting number is connected, so nothing here can reach a real phone.
  insert into public.sms_consents (tenant_id, phone, kind, source, captured_at)
  select tid, x.phone, 'transactional', x.source, x.captured_at
  from jsonb_to_recordset(coalesce(p_data -> 'sms_consents', '[]')) as x(phone text, source text, captured_at timestamptz);
  insert into public.conversations (id, tenant_id, phone, contact_id, unread_count, created_at)
  select x.id, tid, x.phone, x.contact_id, coalesce(x.unread_count, 0), x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'conversations', '[]')) as x(id uuid, phone text, contact_id uuid, unread_count integer,
    created_at timestamptz);
  insert into public.messages (tenant_id, conversation_id, direction, kind, body, status, appointment_id, sent_by, created_at, updated_at)
  select tid, x.conversation_id, x.direction, x.kind, x.body, x.status, x.appointment_id,
         case when x.direction = 'outbound' and x.kind = 'manual' then me end, x.created_at, x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'messages', '[]')) as x(conversation_id uuid, direction public.message_direction,
    kind public.message_kind, body text, status public.message_status, appointment_id uuid, created_at timestamptz);
  update public.conversations c set last_message_at = m.created_at, last_message_preview = left(m.body, 200)
    from (select distinct on (conversation_id) conversation_id, created_at, body from public.messages
          where tenant_id = tid order by conversation_id, created_at desc) m
    where c.id = m.conversation_id;

  -- Automations go in after the leads and bookings, so seeding starts no runs of them.
  insert into public.automations (id, tenant_id, name, trigger, filter, steps, enabled, created_at, updated_at)
  select x.id, tid, x.name, x.trigger, coalesce(x.filter, '{}'), x.steps, coalesce(x.enabled, false), x.created_at, x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'automations', '[]')) as x(id uuid, name text, trigger public.automation_trigger,
    filter jsonb, steps jsonb, enabled boolean, created_at timestamptz);
  insert into public.automation_runs (tenant_id, automation_id, contact_id, lead_id, appointment_id, step, run_at, status, log,
    created_at, finished_at)
  select tid, x.automation_id, x.contact_id, x.lead_id, x.appointment_id, coalesce(x.step, 0), x.run_at, x.status, coalesce(x.log, '[]'),
         x.created_at, x.finished_at
  from jsonb_to_recordset(coalesce(p_data -> 'automation_runs', '[]')) as x(automation_id uuid, contact_id uuid, lead_id uuid,
    appointment_id uuid, step integer, run_at timestamptz, status public.automation_run_status, log jsonb, created_at timestamptz,
    finished_at timestamptz);

  -- AI: approvals waiting and done, one assistant chat, and the latest insight cards.
  update public.ai_settings set autonomy_ceiling = coalesce(p_data #>> '{ai,autonomy_ceiling}', autonomy_ceiling)
    where tenant_id = tid;
  insert into public.ai_actions (tenant_id, action_type, params, summary, contact_id, lead_id, proposed_by, trigger_type, mode,
    status, expires_at, approved_by, approved_at, executed_by, executed_at, finished_at, result, created_at, updated_at)
  select tid, x.action_type, x.params, x.summary, x.contact_id, x.lead_id, 'system', x.trigger_type, coalesce(x.mode, 'approval'),
         x.status, x.expires_at, case when x.approved then me end, case when x.approved then x.finished_at end,
         case when x.approved then me end, case when x.approved then x.finished_at end, x.finished_at, x.result,
         x.created_at, coalesce(x.finished_at, x.created_at)
  from jsonb_to_recordset(coalesce(p_data -> 'ai_actions', '[]')) as x(action_type text, params jsonb, summary text, contact_id uuid,
    lead_id uuid, trigger_type text, mode text, status text, expires_at timestamptz, approved boolean, finished_at timestamptz,
    result jsonb, created_at timestamptz);
  insert into public.ai_threads (id, tenant_id, user_id, title, created_at, updated_at)
  select x.id, tid, me, x.title, x.created_at, x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'ai_threads', '[]')) as x(id uuid, title text, created_at timestamptz);
  insert into public.ai_messages (tenant_id, thread_id, role, body, links, created_at)
  select tid, x.thread_id, x.role, x.body, coalesce(x.links, '[]'), x.created_at
  from jsonb_to_recordset(coalesce(p_data -> 'ai_messages', '[]')) as x(thread_id uuid, role text, body text, links jsonb,
    created_at timestamptz);
  if jsonb_typeof(p_data -> 'insights') = 'object' then
    days := coalesce((p_data #>> '{insights,days}')::integer, 7);
    v_to := date_trunc('hour', now());
    v_from := v_to - make_interval(days => days);
    insert into public.ai_reports (tenant_id, kind, period_from, period_to, title, body, metrics, trigger, created_by, created_at)
    values (tid, 'insights', v_from, v_to, p_data #>> '{insights,title}', p_data #> '{insights,body}',
            jsonb_build_object('current', public.business_metrics(tid, v_from, v_to),
                               'previous', public.business_metrics(tid, v_from - make_interval(days => days), v_from)),
            'weekly', null, v_to);
  end if;

  perform set_config('app.demo_seeding', 'off', true);
  perform app.audit(case when old is null then 'demo.loaded' else 'demo.reset' end, tid, 'tenant', tid::text,
    jsonb_build_object('name', p_data #>> '{tenant,name}', 'slug', p_data #>> '{tenant,slug}',
      'contacts', jsonb_array_length(coalesce(p_data -> 'contacts', '[]')),
      'leads', jsonb_array_length(coalesce(p_data -> 'leads', '[]'))));
  return tid;
end $$;
revoke all on function public.admin_demo_load(jsonb) from public, anon;
grant execute on function public.admin_demo_load(jsonb) to authenticated;
