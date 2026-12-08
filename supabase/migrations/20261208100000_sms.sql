-- Phase 4, part 2: text messages (SMS).
--
-- Each business gets its own texting number (a Twilio number, optionally in its own Twilio
-- subaccount). Only platform admins connect numbers and record carrier registration; the
-- business chooses which automatic texts go out. Conversations and messages make up the
-- two-way inbox. sms_consents records who agreed to texts and who opted out (STOP), so
-- nothing is ever sent to someone who opted out.
--
-- Sending and receiving happen on the server with the service-role key: the app writes the
-- message row first (so limits and opt-outs are checked in one place), then calls Twilio,
-- then records the result. Twilio's webhooks land in /api/webhooks/twilio/*, which check
-- Twilio's signature before calling the functions below.

create type public.sms_account_status as enum ('pending', 'active', 'suspended');
create type public.message_direction as enum ('inbound', 'outbound');
create type public.message_status as enum ('queued', 'sent', 'delivered', 'undelivered', 'failed', 'received', 'simulated', 'blocked');
create type public.message_kind as enum ('manual', 'confirmation', 'reminder', 'change', 'owner_alert', 'auto_reply', 'inbound');

-- ---------------------------------------------------------------- texting account per business
create table public.messaging_accounts (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  status public.sms_account_status not null default 'pending',
  phone_number text unique check (phone_number is null or phone_number ~ '^\+[1-9][0-9]{6,14}$'),
  twilio_subaccount_sid text check (twilio_subaccount_sid is null or twilio_subaccount_sid ~ '^AC[0-9a-f]{32}$'),
  messaging_service_sid text check (messaging_service_sid is null or messaging_service_sid ~ '^MG[0-9a-f]{32}$'),
  a2p_brand_status text not null default 'not_started' check (a2p_brand_status in ('not_started', 'pending', 'approved', 'failed')),
  a2p_campaign_status text not null default 'not_started' check (a2p_campaign_status in ('not_started', 'pending', 'approved', 'failed')),
  -- The business's own choices.
  send_confirmations boolean not null default true,
  send_reminders boolean not null default true,
  owner_alerts boolean not null default true,
  owner_alert_phone text check (owner_alert_phone is null or owner_alert_phone ~ '^\+[1-9][0-9]{6,14}$'),
  -- Safety limit: outbound texts per calendar month (UTC).
  monthly_limit integer not null default 1000 check (monthly_limit between 0 and 100000),
  updated_at timestamptz not null default now()
);
create trigger messaging_accounts_updated_at before update on public.messaging_accounts
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------- consent
create table public.sms_consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  kind text not null default 'transactional' check (kind in ('transactional', 'marketing')),
  source text not null check (source in ('booking_form', 'inbound_text', 'manual', 'keyword')),
  captured_at timestamptz not null default now(),
  opted_out_at timestamptz,
  unique (tenant_id, phone, kind)
);
create index sms_consents_tenant_idx on public.sms_consents (tenant_id);

-- ---------------------------------------------------------------- inbox
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  contact_id uuid,
  last_message_at timestamptz not null default now(),
  last_message_preview text check (last_message_preview is null or char_length(last_message_preview) <= 200),
  unread_count integer not null default 0 check (unread_count >= 0),
  created_at timestamptz not null default now(),
  unique (id, tenant_id),
  unique (tenant_id, phone),
  foreign key (contact_id, tenant_id) references public.contacts (id, tenant_id) on delete set null (contact_id)
);
create index conversations_tenant_recent_idx on public.conversations (tenant_id, last_message_at desc);
create index conversations_contact_idx on public.conversations (contact_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  conversation_id uuid not null,
  direction public.message_direction not null,
  kind public.message_kind not null,
  body text not null check (char_length(body) between 1 and 1600),
  status public.message_status not null,
  twilio_sid text unique check (twilio_sid is null or twilio_sid ~ '^(SM|MM)[0-9a-f]{32}$'),
  error_code text check (error_code is null or char_length(error_code) <= 40),
  segments integer not null default 1 check (segments between 1 and 20),
  appointment_id uuid,
  sent_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (conversation_id, tenant_id) references public.conversations (id, tenant_id) on delete cascade,
  foreign key (appointment_id, tenant_id) references public.appointments (id, tenant_id) on delete set null (appointment_id)
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);
create index messages_tenant_month_idx on public.messages (tenant_id, created_at) where direction = 'outbound';
create index messages_appointment_idx on public.messages (appointment_id);
create index messages_sent_by_idx on public.messages (sent_by);
create trigger messages_updated_at before update on public.messages
  for each row execute function app.set_updated_at();

alter table public.appointments add column reminder_sent_at timestamptz;

-- ---------------------------------------------------------------- RLS + grants
alter table public.messaging_accounts enable row level security;
alter table public.messaging_accounts force row level security;
alter table public.sms_consents enable row level security;
alter table public.sms_consents force row level security;
alter table public.conversations enable row level security;
alter table public.conversations force row level security;
alter table public.messages enable row level security;
alter table public.messages force row level security;

revoke all on public.messaging_accounts, public.sms_consents, public.conversations, public.messages from anon, authenticated;

-- Everyone in the business can see the texting setup; admins choose the automatic texts.
-- Numbers, Twilio ids, registration status and limits are set by platform admins only.
grant select on public.messaging_accounts to authenticated;
grant update (send_confirmations, send_reminders, owner_alerts, owner_alert_phone) on public.messaging_accounts to authenticated;
create policy messaging_accounts_select on public.messaging_accounts for select to authenticated using (app.can_read(tenant_id));
create policy messaging_accounts_update on public.messaging_accounts for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));

-- Consent records are evidence: members can read them, nobody in the dashboard edits them.
grant select on public.sms_consents to authenticated;
create policy sms_consents_select on public.sms_consents for select to authenticated using (app.can_read(tenant_id));

-- Inbox: members read; staff+ mark conversations read. Sending goes through the server.
grant select on public.conversations, public.messages to authenticated;
grant update (unread_count) on public.conversations to authenticated;
create policy conversations_select on public.conversations for select to authenticated using (app.can_read(tenant_id));
create policy conversations_update on public.conversations for update to authenticated
  using (app.can_write(tenant_id, 'staff')) with check (app.can_write(tenant_id, 'staff') and unread_count = 0);
create policy messages_select on public.messages for select to authenticated using (app.can_read(tenant_id));

-- ---------------------------------------------------------------- platform admin: connect a number
create function public.admin_set_messaging_account(
  p_tenant uuid,
  p_phone text,
  p_subaccount_sid text,
  p_messaging_service_sid text,
  p_status public.sms_account_status,
  p_brand_status text,
  p_campaign_status text,
  p_monthly_limit integer
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  insert into public.messaging_accounts (tenant_id, phone_number, twilio_subaccount_sid, messaging_service_sid, status,
                                         a2p_brand_status, a2p_campaign_status, monthly_limit)
  values (p_tenant, nullif(trim(p_phone), ''), nullif(trim(p_subaccount_sid), ''), nullif(trim(p_messaging_service_sid), ''),
          p_status, p_brand_status, p_campaign_status, p_monthly_limit)
  on conflict (tenant_id) do update set
    phone_number = excluded.phone_number,
    twilio_subaccount_sid = excluded.twilio_subaccount_sid,
    messaging_service_sid = excluded.messaging_service_sid,
    status = excluded.status,
    a2p_brand_status = excluded.a2p_brand_status,
    a2p_campaign_status = excluded.a2p_campaign_status,
    monthly_limit = excluded.monthly_limit;
  if p_status = 'active' and (select phone_number from public.messaging_accounts where tenant_id = p_tenant) is null then
    raise exception 'an active account needs a phone number' using errcode = '23514';
  end if;
  perform app.audit('sms.account_updated', p_tenant, 'messaging_account', p_tenant::text,
                    jsonb_build_object('status', p_status, 'phone', p_phone));
end $$;

-- ---------------------------------------------------------------- server: queue an outbound text
-- Checks everything that decides whether a text may go out, then records it as queued (or
-- blocked, with the reason). Returns what the server needs to send it.
--  * the business is active and its texting account is active with a number
--    (p_simulate: no Twilio keys yet, so the text is recorded as simulated and never sent)
--  * the recipient hasn't opted out
--  * automatic texts to customers need their consent; a manual reply needs consent or an
--    earlier text from them
--  * monthly limit, and at most 10 texts to one number per hour
create function public.sms_queue(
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
  elsif p_kind in ('confirmation', 'reminder', 'change')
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
            -- Plain text fits 160 characters per single text, 153 per part; emoji and other
            -- special characters 70 / 67. (Close enough for counting; Twilio reports the truth.)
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

-- The result of handing a text to Twilio.
create function public.sms_mark_sent(p_message uuid, p_twilio_sid text, p_status public.message_status, p_error text)
returns void
language sql security definer set search_path = '' as $$
  update public.messages set twilio_sid = coalesce(p_twilio_sid, twilio_sid), status = p_status, error_code = left(p_error, 40)
  where id = p_message and status in ('queued', 'sent')
$$;

-- Delivery updates from Twilio's status callback. Never moves a message backwards.
create function public.sms_status_update(p_twilio_sid text, p_status text, p_error text)
returns void
language plpgsql security definer set search_path = '' as $$
declare s public.message_status;
begin
  s := case p_status
         when 'sent' then 'sent' when 'delivered' then 'delivered' when 'undelivered' then 'undelivered'
         when 'failed' then 'failed' else null end;
  if s is null then return; end if;
  update public.messages set status = s, error_code = coalesce(left(p_error, 40), error_code)
    where twilio_sid = p_twilio_sid and status in ('queued', 'sent');
end $$;

-- An incoming text. Finds the business by the number it was sent to, files it in the
-- conversation, and handles STOP / START / HELP. Twilio's own opt-out filter also blocks
-- texts to people who replied STOP; this keeps Nexora's records in step with it.
create function public.sms_receive(p_to text, p_from text, p_body text, p_twilio_sid text, p_opt_out_type text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  acct public.messaging_accounts;
  conv public.conversations;
  v_body text := left(coalesce(p_body, ''), 1600);
  v_word text := upper(trim(regexp_replace(coalesce(p_body, ''), '[^A-Za-z]', '', 'g')));
  v_keyword text;
  v_contact uuid;
begin
  select * into acct from public.messaging_accounts where phone_number = p_to;
  if acct.tenant_id is null then return jsonb_build_object('known', false); end if;
  if p_from is null or p_from !~ '^\+[1-9][0-9]{6,14}$' then return jsonb_build_object('known', false); end if;

  v_keyword := case
    when upper(coalesce(p_opt_out_type, '')) in ('STOP', 'START', 'HELP') then upper(p_opt_out_type)
    when v_word in ('STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'REVOKE') then 'STOP'
    when v_word in ('START', 'UNSTOP', 'YES', 'OPTIN') then 'START'
    when v_word in ('HELP', 'INFO') then 'HELP'
    else null end;

  select id into v_contact from public.contacts where tenant_id = acct.tenant_id and phone = p_from;
  insert into public.conversations (tenant_id, phone, contact_id)
    values (acct.tenant_id, p_from, v_contact)
    on conflict (tenant_id, phone) do update set contact_id = coalesce(public.conversations.contact_id, excluded.contact_id)
    returning * into conv;

  -- Twilio retries webhooks; the same message is only filed once.
  if p_twilio_sid is not null and exists (select 1 from public.messages where twilio_sid = p_twilio_sid) then
    return jsonb_build_object('known', true, 'duplicate', true, 'tenant_id', acct.tenant_id, 'keyword', v_keyword);
  end if;

  if v_body <> '' then
    insert into public.messages (tenant_id, conversation_id, direction, kind, body, status, twilio_sid)
      values (acct.tenant_id, conv.id, 'inbound', 'inbound', v_body, 'received', p_twilio_sid);
    update public.conversations set last_message_at = now(), last_message_preview = left(v_body, 200),
      unread_count = unread_count + 1 where id = conv.id;
  end if;

  if v_keyword = 'STOP' then
    insert into public.sms_consents (tenant_id, phone, kind, source, opted_out_at)
      values (acct.tenant_id, p_from, 'transactional', 'keyword', now())
      on conflict (tenant_id, phone, kind) do update set opted_out_at = now();
    update public.sms_consents set opted_out_at = coalesce(opted_out_at, now())
      where tenant_id = acct.tenant_id and phone = p_from;
  elsif v_keyword = 'START' then
    insert into public.sms_consents (tenant_id, phone, kind, source)
      values (acct.tenant_id, p_from, 'transactional', 'keyword')
      on conflict (tenant_id, phone, kind) do update set opted_out_at = null, captured_at = now(), source = 'keyword';
  elsif v_keyword is null and not exists (select 1 from public.sms_consents where tenant_id = acct.tenant_id and phone = p_from) then
    -- Someone who texts the business first may get replies about what they asked.
    insert into public.sms_consents (tenant_id, phone, kind, source) values (acct.tenant_id, p_from, 'transactional', 'inbound_text');
  end if;

  if v_contact is not null and v_body <> '' then
    insert into public.activities (tenant_id, contact_id, type, body, meta)
      values (acct.tenant_id, v_contact, 'sms', v_body, jsonb_build_object('direction', 'inbound', 'conversation_id', conv.id));
  end if;

  return jsonb_build_object(
    'known', true,
    'tenant_id', acct.tenant_id,
    'tenant_slug', (select slug from public.tenants where id = acct.tenant_id),
    'business_name', (select name from public.tenants where id = acct.tenant_id),
    'business_phone', (select phone from public.business_profiles where tenant_id = acct.tenant_id),
    'conversation_id', conv.id,
    'contact_name', (select name from public.contacts where id = v_contact),
    'keyword', v_keyword,
    'owner_alerts', acct.owner_alerts,
    'owner_alert_phone', acct.owner_alert_phone);
end $$;

-- Records that a customer agreed to texts about their booking.
create function public.sms_record_consent(p_tenant uuid, p_phone text, p_source text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.sms_consents (tenant_id, phone, kind, source)
    values (p_tenant, p_phone, 'transactional', p_source)
    on conflict (tenant_id, phone, kind) do update
      -- Agreeing again on a booking form opts back in; an earlier opt-out is otherwise kept.
      set captured_at = now(), source = excluded.source, opted_out_at = null;
end $$;

-- Appointments that need tomorrow's reminder: scheduled, starting tomorrow in the
-- business's own time zone, customer agreed to texts, not reminded yet. Marks them as
-- reminded in the same step, so two runs can't both send.
create function public.sms_claim_reminders(p_limit integer default 200)
returns table (appointment_id uuid, tenant_id uuid, phone text, service_name text, starts_at timestamptz,
               timezone text, business_name text, manage_token_hash text, site_slug text, primary_domain text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with due as (
    select a.id from public.appointments a
      join public.tenants t on t.id = a.tenant_id and t.status = 'active'
      join public.messaging_accounts m on m.tenant_id = a.tenant_id and m.status = 'active' and m.send_reminders
    where a.status = 'scheduled' and a.sms_opt_in and a.reminder_sent_at is null
      and a.starts_at > now()
      and (a.starts_at at time zone t.timezone)::date = (now() at time zone t.timezone)::date + 1
    order by a.starts_at
    limit p_limit
    for update of a skip locked
  ), marked as (
    update public.appointments a set reminder_sent_at = now() from due where a.id = due.id returning a.*
  )
  select mk.id, mk.tenant_id, c.phone, mk.service_name, mk.starts_at, t.timezone, t.name, mk.manage_token_hash,
         s.slug, (select d.hostname from public.domains d where d.site_id = s.id and d.is_primary and d.status = 'active')
  from marked mk
  join public.contacts c on c.id = mk.contact_id
  join public.tenants t on t.id = mk.tenant_id
  left join public.sites s on s.id = mk.site_id
  where c.phone is not null;
end $$;

-- ---------------------------------------------------------------- audit names
-- Lets the dashboard's impersonation audit entries for the CRM, booking and texting through
-- (the hardening migration limited names to website events).
create or replace function public.record_audit_event(p_tenant uuid, p_action text, p_target_type text default null,
  p_target_id text default null, p_metadata jsonb default '{}'::jsonb, p_impersonation uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_action !~ '^(site|page|media|business|contact|lead|pipeline|task|appointment|service|sms)\.[a-z_]+$' then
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

-- ---------------------------------------------------------------- function access
revoke all on function public.admin_set_messaging_account(uuid, text, text, text, public.sms_account_status, text, text, integer) from public, anon;
grant execute on function public.admin_set_messaging_account(uuid, text, text, text, public.sms_account_status, text, text, integer) to authenticated;

revoke all on function public.sms_queue(uuid, text, text, public.message_kind, uuid, uuid, boolean),
  public.sms_mark_sent(uuid, text, public.message_status, text),
  public.sms_status_update(text, text, text),
  public.sms_receive(text, text, text, text, text),
  public.sms_record_consent(uuid, text, text),
  public.sms_claim_reminders(integer)
  from public, anon, authenticated;
grant execute on function public.sms_queue(uuid, text, text, public.message_kind, uuid, uuid, boolean),
  public.sms_mark_sent(uuid, text, public.message_status, text),
  public.sms_status_update(text, text, text),
  public.sms_receive(text, text, text, text, text),
  public.sms_record_consent(uuid, text, text),
  public.sms_claim_reminders(integer)
  to service_role;
