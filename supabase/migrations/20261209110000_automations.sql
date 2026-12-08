-- Phase 7 part 1: automations.
--
-- An automation is "when <trigger> (optionally only for <filter>), do these steps in order".
-- Steps are: wait, send a text, add a follow-up task, add a tag, move the lead to a stage.
--
--   * Events come from triggers on leads and appointments, so every way a lead or booking is
--     created (dashboard, website form, booking widget, AI) starts the same automations.
--   * Each event that matches an enabled automation becomes an automation_runs row.
--   * A job (every minute, via Supabase pg_cron + pg_net, plus a daily Vercel cron backstop)
--     claims due runs and works through their steps. Texts go through sms_queue(), so consent,
--     STOP, monthly limits and test mode all apply.
--   * A run stops by itself when it no longer makes sense: the booking was cancelled, the
--     lead moved on to another stage, the lead or contact was deleted, or the automation was
--     turned off.

-- ---------------------------------------------------------------- types
create type public.automation_trigger as enum (
  'lead_created', 'lead_stage_changed', 'appointment_booked', 'appointment_completed', 'appointment_cancelled');
create type public.automation_run_status as enum ('waiting', 'running', 'done', 'stopped', 'failed');

-- Texts sent by an automation. (Used as text inside functions below, so this file can run in
-- one transaction.)
alter type public.message_kind add value if not exists 'automation';

-- Where customers leave a review (usually the Google review link). Used by {review_link}.
alter table public.business_profiles add column review_url text
  check (review_url is null or (char_length(review_url) <= 500 and review_url ~ '^https://[^\s]+$'));

-- ---------------------------------------------------------------- step validation
-- Shape check for an automation's steps. The app validates the details with Zod; this keeps
-- anything else out of the table.
create function app.automation_steps_ok(p_steps jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_steps) = 'array'
     and jsonb_array_length(p_steps) between 1 and 20
     and not exists (
       select 1 from jsonb_array_elements(p_steps) s
       where jsonb_typeof(s) <> 'object'
          or not (s ->> 'type' = any (array['wait', 'text', 'task', 'tag', 'stage']))
          or (s ->> 'type' = 'wait' and not coalesce((s ->> 'minutes') ~ '^\d{1,6}$' and (s ->> 'minutes')::int between 1 and 129600, false))
          or (s ->> 'type' = 'text' and not coalesce(char_length(trim(s ->> 'body')) between 1 and 640, false))
          or (s ->> 'type' = 'task' and not coalesce(char_length(trim(s ->> 'title')) between 1 and 200, false))
          or (s ->> 'type' = 'tag' and not coalesce(char_length(trim(s ->> 'tag')) between 1 and 40, false))
          or (s ->> 'type' = 'stage' and not coalesce((s ->> 'stage_id') ~ '^[0-9a-f-]{36}$', false)))
$$;

-- ---------------------------------------------------------------- tables
create table public.automations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  trigger public.automation_trigger not null,
  -- Only run for matching events. Keys: stage_id, service_id, source. Empty = every event.
  filter jsonb not null default '{}'::jsonb check (jsonb_typeof(filter) = 'object'),
  steps jsonb not null check (app.automation_steps_ok(steps)),
  enabled boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id)
);
create index automations_tenant_idx on public.automations (tenant_id, trigger) where enabled;
create index automations_created_by_idx on public.automations (created_by);
create trigger automations_updated_at before update on public.automations
  for each row execute function app.set_updated_at();

create table public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  automation_id uuid not null,
  contact_id uuid not null,
  lead_id uuid,
  appointment_id uuid,
  step integer not null default 0 check (step between 0 and 20),
  run_at timestamptz not null default now(),
  status public.automation_run_status not null default 'waiting',
  attempts integer not null default 0,
  locked_until timestamptz,
  -- What happened, step by step: [{ "at", "step", "type", "result" }]. Capped at 40 entries.
  log jsonb not null default '[]'::jsonb,
  last_error text check (last_error is null or char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (automation_id, tenant_id) references public.automations (id, tenant_id) on delete cascade,
  foreign key (contact_id, tenant_id) references public.contacts (id, tenant_id) on delete cascade,
  foreign key (lead_id, tenant_id) references public.leads (id, tenant_id) on delete cascade,
  foreign key (appointment_id, tenant_id) references public.appointments (id, tenant_id) on delete cascade
);
create index automation_runs_due_idx on public.automation_runs (run_at) where status in ('waiting', 'running');
create index automation_runs_automation_idx on public.automation_runs (automation_id, created_at desc);
create index automation_runs_tenant_idx on public.automation_runs (tenant_id, created_at desc);
create index automation_runs_contact_idx on public.automation_runs (contact_id);
create index automation_runs_lead_idx on public.automation_runs (lead_id);
create index automation_runs_appointment_idx on public.automation_runs (appointment_id);

-- ---------------------------------------------------------------- RLS + grants
alter table public.automations enable row level security;
alter table public.automations force row level security;
alter table public.automation_runs enable row level security;
alter table public.automation_runs force row level security;
revoke all on public.automations, public.automation_runs from anon, authenticated;

-- Everyone in the business can see automations and their runs; owners and admins change them.
grant select, delete on public.automations to authenticated;
grant insert (tenant_id, name, trigger, filter, steps, enabled) on public.automations to authenticated;
grant update (name, trigger, filter, steps, enabled) on public.automations to authenticated;
create policy automations_select on public.automations for select to authenticated using (app.can_read(tenant_id));
create policy automations_insert on public.automations for insert to authenticated with check (app.can_write(tenant_id, 'admin'));
create policy automations_update on public.automations for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));
create policy automations_delete on public.automations for delete to authenticated using (app.can_write(tenant_id, 'admin'));

-- Runs are written by the system. Staff and up may stop a run that is still waiting.
grant select on public.automation_runs to authenticated;
grant update (status) on public.automation_runs to authenticated;
create policy automation_runs_select on public.automation_runs for select to authenticated using (app.can_read(tenant_id));
create policy automation_runs_stop on public.automation_runs for update to authenticated
  using (app.can_write(tenant_id, 'staff') and status = 'waiting')
  with check (app.can_write(tenant_id, 'staff') and status = 'stopped');

create function app.automations_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.created_by := coalesce(auth.uid(), new.created_by); end if;
  return new;
end $$;
create trigger automations_stamp before insert on public.automations
  for each row execute function app.automations_stamp();

-- A filter or "move to stage" step must point at this business's own stages and services.
create function app.automations_check_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.filter ->> 'stage_id') is not null and not exists (
       select 1 from public.pipeline_stages s where s.tenant_id = new.tenant_id and s.id::text = new.filter ->> 'stage_id') then
    raise exception 'unknown stage' using errcode = '23503';
  end if;
  if (new.filter ->> 'service_id') is not null and not exists (
       select 1 from public.services s where s.tenant_id = new.tenant_id and s.id::text = new.filter ->> 'service_id') then
    raise exception 'unknown service' using errcode = '23503';
  end if;
  if exists (
       select 1 from jsonb_array_elements(new.steps) st
       where st ->> 'type' = 'stage'
         and not exists (select 1 from public.pipeline_stages s where s.tenant_id = new.tenant_id and s.id::text = st ->> 'stage_id')) then
    raise exception 'unknown stage' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger automations_check_refs before insert or update on public.automations
  for each row execute function app.automations_check_refs();

-- Stopping a run from the dashboard records when.
create function app.automation_runs_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status in ('done', 'stopped', 'failed') and old.status not in ('done', 'stopped', 'failed') then
    new.finished_at := now();
    new.locked_until := null;
  end if;
  return new;
end $$;
create trigger automation_runs_stamp before update on public.automation_runs
  for each row execute function app.automation_runs_stamp();

-- ---------------------------------------------------------------- events
-- Starts a run of every enabled automation of this business that listens for the event and
-- whose filter matches. p_attrs holds the event's stage_id / service_id / source.
create function app.automation_enqueue(
  p_tenant uuid, p_trigger public.automation_trigger, p_contact uuid, p_lead uuid, p_appointment uuid, p_attrs jsonb)
returns void
language sql security definer set search_path = '' as $$
  insert into public.automation_runs (tenant_id, automation_id, contact_id, lead_id, appointment_id)
  select a.tenant_id, a.id, p_contact, p_lead, p_appointment
  from public.automations a
  where a.tenant_id = p_tenant and a.trigger = p_trigger and a.enabled
    and not exists (
      select 1 from jsonb_each_text(a.filter) f
      where f.value <> '' and f.value is distinct from (p_attrs ->> f.key))
$$;

create function app.automation_lead_events() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform app.automation_enqueue(new.tenant_id, 'lead_created', new.contact_id, new.id, null,
      jsonb_build_object('stage_id', new.stage_id, 'source', new.source));
  elsif new.stage_id is distinct from old.stage_id then
    perform app.automation_enqueue(new.tenant_id, 'lead_stage_changed', new.contact_id, new.id, null,
      jsonb_build_object('stage_id', new.stage_id, 'source', new.source));
  end if;
  return null;
end $$;
create trigger leads_automations after insert or update of stage_id on public.leads
  for each row execute function app.automation_lead_events();

create function app.automation_appointment_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.automation_trigger;
begin
  if tg_op = 'INSERT' then
    t := case new.status when 'scheduled' then 'appointment_booked' when 'completed' then 'appointment_completed' else null end;
  elsif new.status is distinct from old.status then
    t := case new.status when 'completed' then 'appointment_completed' when 'cancelled' then 'appointment_cancelled' else null end;
  end if;
  if t is not null then
    perform app.automation_enqueue(new.tenant_id, t, new.contact_id, new.lead_id, new.id,
      jsonb_build_object('service_id', new.service_id, 'source', new.source));
  end if;
  return null;
end $$;
create trigger appointments_automations after insert or update of status on public.appointments
  for each row execute function app.automation_appointment_events();

-- ---------------------------------------------------------------- the runner (service role)
-- Why a run should stop now, or null to carry on.
create function app.automation_stop_reason(r public.automation_runs) returns text
language plpgsql stable security definer set search_path = '' as $$
declare a public.automations; ap public.appointments; l public.leads;
begin
  select * into a from public.automations where id = r.automation_id;
  if not found or not a.enabled then return 'automation turned off'; end if;
  if not exists (select 1 from public.tenants t where t.id = r.tenant_id and t.status = 'active') then
    return 'business not active';
  end if;
  if r.appointment_id is not null then
    select * into ap from public.appointments where id = r.appointment_id;
    if a.trigger = 'appointment_booked' and ap.status <> 'scheduled' then return 'appointment no longer scheduled'; end if;
    if a.trigger = 'appointment_completed' and ap.status <> 'completed' then return 'appointment no longer completed'; end if;
    if a.trigger = 'appointment_cancelled' and ap.status <> 'cancelled' then return 'appointment no longer cancelled'; end if;
  end if;
  if a.trigger = 'lead_stage_changed' and r.lead_id is not null then
    select * into l from public.leads where id = r.lead_id;
    if (a.filter ->> 'stage_id') is not null and l.stage_id::text <> a.filter ->> 'stage_id' then
      return 'lead moved to another stage';
    end if;
  end if;
  return null;
end $$;

-- Claims up to p_limit due runs (each for 5 minutes) and returns everything needed to work
-- through them. Runs that should stop are stopped here and not returned.
create function public.automation_claim(p_limit integer)
returns table (
  run_id uuid, tenant_id uuid, step integer, steps jsonb, trigger public.automation_trigger,
  contact_id uuid, contact_name text, contact_phone text, lead_id uuid, appointment_id uuid,
  business_name text, timezone text, review_url text, service_name text, starts_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare r public.automation_runs; v_reason text;
begin
  for r in
    select * from public.automation_runs ar
    where (ar.status = 'waiting' and ar.run_at <= now())
       or (ar.status = 'running' and ar.locked_until < now())
    order by ar.run_at
    limit greatest(1, least(p_limit, 200))
    for update skip locked
  loop
    v_reason := app.automation_stop_reason(r);
    if v_reason is not null then
      update public.automation_runs ar set status = 'stopped', last_error = v_reason where ar.id = r.id;
      continue;
    end if;
    if r.attempts >= 5 then
      update public.automation_runs ar set status = 'failed', last_error = coalesce(ar.last_error, 'gave up after 5 tries') where ar.id = r.id;
      continue;
    end if;
    update public.automation_runs ar
       set status = 'running', attempts = ar.attempts + 1, locked_until = now() + interval '5 minutes'
     where ar.id = r.id;
    return query
      select r.id, r.tenant_id, r.step, a.steps, a.trigger,
             c.id, c.name, c.phone, r.lead_id, r.appointment_id,
             t.name, t.timezone, bp.review_url, ap.service_name, ap.starts_at
      from public.automations a
      join public.contacts c on c.id = r.contact_id
      join public.tenants t on t.id = r.tenant_id
      left join public.business_profiles bp on bp.tenant_id = r.tenant_id
      left join public.appointments ap on ap.id = r.appointment_id
      where a.id = r.automation_id;
  end loop;
end $$;

-- Records progress. p_status 'waiting' (with p_run_at) pauses at p_step; 'done', 'stopped'
-- and 'failed' finish the run; 'running' just moves to p_step.
create function public.automation_progress(
  p_run uuid, p_step integer, p_status public.automation_run_status, p_run_at timestamptz, p_entry jsonb, p_error text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.automation_runs ar
     set step = least(greatest(p_step, 0), 20),
         status = p_status,
         run_at = coalesce(p_run_at, ar.run_at),
         attempts = case when p_status = 'waiting' then 0 else ar.attempts end,
         locked_until = case when p_status = 'running' then ar.locked_until else null end,
         last_error = case when p_error is null then ar.last_error else left(p_error, 300) end,
         log = case when p_entry is null then ar.log
                    else (case when jsonb_array_length(ar.log) >= 40 then ar.log - 0 else ar.log end)
                         || jsonb_build_array(p_entry || jsonb_build_object('at', now())) end
   where ar.id = p_run and ar.status = 'running';
end $$;

-- The database steps: add a task, add a tag, move the lead. Returns a short result.
create function public.automation_apply(p_run uuid, p_step jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare r public.automation_runs; l public.leads; v_stage public.pipeline_stages; v_days int;
begin
  select * into r from public.automation_runs where id = p_run and status = 'running';
  if not found then raise exception 'run not running' using errcode = 'P0002'; end if;
  case p_step ->> 'type'
    when 'task' then
      v_days := least(greatest(coalesce((p_step ->> 'due_days')::int, 0), 0), 365);
      insert into public.tasks (tenant_id, contact_id, lead_id, title, due_at)
        values (r.tenant_id, r.contact_id, r.lead_id, left(trim(p_step ->> 'title'), 200), now() + make_interval(days => v_days));
      return 'task added';
    when 'tag' then
      update public.contacts
         set tags = case when tags @> array[lower(trim(p_step ->> 'tag'))] or cardinality(tags) >= 20 then tags
                         else tags || lower(trim(p_step ->> 'tag')) end
       where id = r.contact_id and tenant_id = r.tenant_id;
      return 'tag added';
    when 'stage' then
      if r.lead_id is null then return 'skipped: no lead'; end if;
      select * into l from public.leads where id = r.lead_id and tenant_id = r.tenant_id;
      select * into v_stage from public.pipeline_stages
        where id::text = p_step ->> 'stage_id' and tenant_id = r.tenant_id;
      if v_stage.id is null then return 'skipped: stage was deleted'; end if;
      if v_stage.pipeline_id <> l.pipeline_id then return 'skipped: stage is in another pipeline'; end if;
      if l.stage_id = v_stage.id then return 'already in that stage'; end if;
      update public.leads set stage_id = v_stage.id where id = l.id;
      return 'moved to ' || v_stage.name;
    else
      raise exception 'not a database step' using errcode = '22023';
  end case;
end $$;

-- Automation texts need the customer's consent, like confirmations and reminders.
create or replace function public.sms_queue(
  p_tenant uuid,
  p_to text,
  p_body text,
  p_kind public.message_kind,
  p_appointment uuid,
  p_sent_by uuid,
  p_simulate boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  acct public.messaging_accounts;
  conv public.conversations;
  v_body text := left(trim(coalesce(p_body, '')), 1600);
  v_reason text;
  v_status public.message_status;
  v_msg uuid;
  v_contact uuid;
  v_n int;
begin
  if p_to is null or p_to !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'invalid phone' using errcode = '22023'; end if;
  if v_body = '' then raise exception 'empty message' using errcode = '22023'; end if;
  if p_kind = 'inbound' then raise exception 'invalid kind' using errcode = '22023'; end if;
  -- A person sending by hand must be staff or above in this business.
  if p_sent_by is not null and not exists (
      select 1 from public.tenant_members m where m.tenant_id = p_tenant and m.user_id = p_sent_by and m.role in ('owner', 'admin', 'staff'))
     and not exists (select 1 from public.profiles p where p.id = p_sent_by and p.is_platform_admin) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into acct from public.messaging_accounts where tenant_id = p_tenant;

  select id into v_contact from public.contacts where tenant_id = p_tenant and phone = p_to;
  insert into public.conversations (tenant_id, phone, contact_id)
    values (p_tenant, p_to, v_contact)
    on conflict (tenant_id, phone) do update set contact_id = coalesce(public.conversations.contact_id, excluded.contact_id)
    returning * into conv;

  if not exists (select 1 from public.tenants where id = p_tenant and status = 'active') then
    v_reason := 'business not active';
  elsif acct.tenant_id is null or acct.phone_number is null or acct.status <> 'active' then
    v_reason := 'texting not set up';
  elsif exists (select 1 from public.sms_consents where tenant_id = p_tenant and phone = p_to and opted_out_at is not null) then
    v_reason := 'opted out';
  elsif p_kind::text in ('confirmation', 'reminder', 'change', 'automation')
        and not exists (select 1 from public.sms_consents where tenant_id = p_tenant and phone = p_to and opted_out_at is null) then
    v_reason := 'no consent';
  elsif p_kind = 'manual'
        and not exists (select 1 from public.sms_consents where tenant_id = p_tenant and phone = p_to and opted_out_at is null)
        and not exists (select 1 from public.messages where conversation_id = conv.id and direction = 'inbound') then
    v_reason := 'no consent';
  end if;

  if v_reason is null then
    select count(*) into v_n from public.messages
      where tenant_id = p_tenant and direction = 'outbound' and status not in ('blocked')
        and created_at >= date_trunc('month', now());
    if v_n >= acct.monthly_limit then v_reason := 'monthly limit reached'; end if;
  end if;
  if v_reason is null then
    select count(*) into v_n from public.messages
      where conversation_id = conv.id and direction = 'outbound' and status not in ('blocked')
        and created_at > now() - interval '1 hour';
    if v_n >= 10 then v_reason := 'too many texts to this number'; end if;
  end if;

  v_status := case when v_reason is not null then 'blocked' when p_simulate then 'simulated' else 'queued' end;
  insert into public.messages (tenant_id, conversation_id, direction, kind, body, status, error_code, segments, appointment_id, sent_by)
    values (p_tenant, conv.id, 'outbound', p_kind, v_body, v_status, v_reason,
            case when v_body ~ '^[[:ascii:]]*$'
                 then case when char_length(v_body) <= 160 then 1 else least(20, ceil(char_length(v_body) / 153.0)::int) end
                 else case when char_length(v_body) <= 70 then 1 else least(20, ceil(char_length(v_body) / 67.0)::int) end end,
            p_appointment, p_sent_by)
    returning id into v_msg;

  if v_reason is null then
    update public.conversations set last_message_at = now(), last_message_preview = left(v_body, 200) where id = conv.id;
  end if;

  return jsonb_build_object(
    'message_id', v_msg,
    'conversation_id', conv.id,
    'status', v_status,
    'reason', v_reason,
    'from', acct.phone_number,
    'subaccount_sid', acct.twilio_subaccount_sid,
    'messaging_service_sid', acct.messaging_service_sid);
end $$;

-- ---------------------------------------------------------------- job secret
-- The every-minute job authenticates with a secret made here, so nobody has to copy one.
create table app.job_secrets (
  name text primary key,
  secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
revoke all on app.job_secrets from public, anon, authenticated;
insert into app.job_secrets (name) values ('automations');

create function public.job_secret_valid(p_name text, p_secret text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.job_secrets s where s.name = p_name and s.secret = p_secret and char_length(p_secret) = 64)
$$;

-- ---------------------------------------------------------------- grants for functions
revoke all on function public.automation_claim(integer) from public, anon, authenticated;
revoke all on function public.automation_progress(uuid, integer, public.automation_run_status, timestamptz, jsonb, text) from public, anon, authenticated;
revoke all on function public.automation_apply(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.job_secret_valid(text, text) from public, anon, authenticated;
grant execute on function public.automation_claim(integer) to service_role;
grant execute on function public.automation_progress(uuid, integer, public.automation_run_status, timestamptz, jsonb, text) to service_role;
grant execute on function public.automation_apply(uuid, jsonb) to service_role;
grant execute on function public.job_secret_valid(text, text) to service_role;
revoke all on function app.automation_enqueue(uuid, public.automation_trigger, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function app.automation_stop_reason(public.automation_runs) from public, anon, authenticated;
revoke all on function app.automation_steps_ok(jsonb) from public, anon;
grant execute on function app.automation_steps_ok(jsonb) to authenticated, service_role;

-- business_profiles.review_url is edited with the rest of the business details.
grant update (review_url) on public.business_profiles to authenticated;

-- ---------------------------------------------------------------- every-minute schedule
-- Supabase includes pg_cron and pg_net. Each minute the database asks the app to work through
-- due runs. (On plain Postgres, as in the test suite, these extensions don't exist; skip.)
do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron;
    perform cron.schedule('nexora-automations', '* * * * *', $job$
      select net.http_post(
        url := 'https://nexora-phi-sooty.vercel.app/api/jobs/automations',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select secret from app.job_secrets where name = 'automations')),
        body := '{}'::jsonb,
        timeout_milliseconds := 10000)
    $job$);
  end if;
end $do$;

-- ---------------------------------------------------------------- audit names
-- Allow automation.* audit events (impersonation edits, deletes).
create or replace function public.record_audit_event(p_tenant uuid, p_action text, p_target_type text default null,
  p_target_id text default null, p_metadata jsonb default '{}'::jsonb, p_impersonation uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_action !~ '^(site|page|media|business|contact|lead|pipeline|task|appointment|service|sms|automation)\.[a-z_]+$' then
    raise exception 'invalid action name' using errcode = '22023';
  end if;
  if not (app.is_platform_admin() or (p_tenant is not null and app.has_tenant_role(p_tenant, 'admin'))) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_impersonation is not null and not exists (
    select 1 from public.admin_impersonations i
    where i.id = p_impersonation and i.admin_id = auth.uid()) then
    raise exception 'invalid impersonation' using errcode = '42501';
  end if;
  perform app.audit(p_action, p_tenant, p_target_type, p_target_id, p_metadata, p_impersonation);
end $$;
