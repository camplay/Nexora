-- Marketing M0: campaigns, tracked links, manually entered spend, attribution touches, the
-- campaign report, and the encrypted store for future platform connections.
--
-- Money rules: marketing_spend is what a business tells us it spent (flyers, an ad account
-- not yet connected). Nexora never pays for ads. AI cost stays in ai_usage and is never mixed
-- in here.

-- ---------------------------------------------------------------- channels
-- One list for touches, spend and campaigns. Kept in a function so CHECKs and the report agree.
create function app.marketing_channel_ok(c text) returns boolean
language sql immutable set search_path = '' as $$
  select c in ('paid_search', 'paid_social', 'social', 'email', 'sms', 'organic_search',
               'referral', 'display', 'direct', 'offline', 'other')
$$;

-- Works out a channel from what the visitor arrived with. Same rules as the TypeScript labels
-- in src/lib/marketing/channels.ts; tested in supabase/tests/marketing.sql.
create function app.marketing_channel(p_medium text, p_source text, p_referrer_host text, p_click_ids jsonb)
returns text
language plpgsql immutable set search_path = '' as $$
declare
  m text := lower(coalesce(p_medium, ''));
  s text := lower(coalesce(p_source, ''));
  r text := lower(coalesce(p_referrer_host, ''));
  ids jsonb := coalesce(p_click_ids, '{}'::jsonb);
begin
  if m in ('cpc', 'ppc', 'paid', 'paidsearch', 'paid_search', 'paid-search', 'sem') then
    return case when s ~ '(facebook|instagram|meta|tiktok|linkedin|pinterest|snapchat|twitter|^x$)' then 'paid_social' else 'paid_search' end;
  end if;
  if m in ('paid_social', 'paidsocial', 'paid-social', 'social_paid', 'cpm') then return 'paid_social'; end if;
  if m in ('email', 'e-mail', 'newsletter') then return 'email'; end if;
  if m in ('sms', 'text', 'mms') then return 'sms'; end if;
  if m in ('social', 'social-media', 'social_media', 'organic_social', 'organic-social') then return 'social'; end if;
  if m in ('display', 'banner', 'video') then return 'display'; end if;
  if m in ('referral', 'partner', 'affiliate') then return 'referral'; end if;
  if m in ('offline', 'print', 'flyer', 'qr', 'radio', 'tv', 'mail', 'direct_mail') then return 'offline'; end if;
  if m <> '' then return 'other'; end if;
  -- No medium: click ids added by the ad platforms.
  if ids ? 'gclid' or ids ? 'gbraid' or ids ? 'wbraid' or ids ? 'msclkid' then return 'paid_search'; end if;
  if ids ? 'ttclid' then return 'paid_social'; end if;
  if ids ? 'fbclid' then return 'social'; end if;
  if s <> '' then return 'other'; end if;
  if r = '' then return 'direct'; end if;
  if r ~ '(^|\.)(google|bing|duckduckgo|yahoo|ecosia|baidu|yandex|brave)\.' or r ~ '(^|\.)search\.' then return 'organic_search'; end if;
  if r ~ '(^|\.)(facebook|instagram|tiktok|linkedin|pinterest|reddit|youtube|nextdoor|threads)\.(com|net)$'
     or r in ('t.co', 'x.com', 'lnkd.in', 'fb.me', 'l.facebook.com', 'lm.facebook.com', 'm.facebook.com') then return 'social'; end if;
  return 'referral';
end $$;

-- ---------------------------------------------------------------- settings
create table public.marketing_settings (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  -- A lead is credited to a touch that happened at most this many days before it.
  attribution_window_days integer not null default 30 check (attribution_window_days between 7 and 90),
  attribution_model text not null default 'last' check (attribution_model in ('first', 'last')),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- campaigns
create table public.marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  -- The utm_campaign value its links carry. Visits with this value are credited to it.
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9_-]{0,59}$'),
  goal text not null default 'leads' check (goal in ('leads', 'bookings', 'sales', 'awareness', 'retention', 'reviews')),
  channel text not null default 'other' check (app.marketing_channel_ok(channel) or channel = 'mixed'),
  status text not null default 'draft' check (status in ('draft', 'active', 'paused', 'ended')),
  starts_on date,
  ends_on date check (ends_on is null or starts_on is null or ends_on >= starts_on),
  -- What the business plans to spend, for its own reference. Nexora never charges it.
  budget_cents bigint check (budget_cents is null or budget_cents between 0 and 10000000000),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, slug),
  unique (id, tenant_id)
);
create index marketing_campaigns_tenant_idx on public.marketing_campaigns (tenant_id, status);

create table public.campaign_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  campaign_id uuid not null,
  label text not null check (char_length(trim(label)) between 1 and 80),
  destination text not null check (destination ~ '^https?://[^\s]+$' and char_length(destination) <= 1000),
  utm_source text not null check (utm_source ~ '^[a-z0-9][a-z0-9._-]{0,59}$'),
  utm_medium text not null check (utm_medium ~ '^[a-z0-9][a-z0-9._-]{0,59}$'),
  utm_content text check (utm_content is null or utm_content ~ '^[a-z0-9][a-z0-9._-]{0,59}$'),
  utm_term text check (utm_term is null or char_length(utm_term) between 1 and 100),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (campaign_id, tenant_id) references public.marketing_campaigns (id, tenant_id) on delete cascade
);
create index campaign_links_campaign_idx on public.campaign_links (campaign_id);
create index campaign_links_tenant_idx on public.campaign_links (tenant_id);

-- ---------------------------------------------------------------- spend the business entered
create table public.marketing_spend (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  campaign_id uuid,
  channel text not null check (app.marketing_channel_ok(channel)),
  -- First day of the month the money was spent in.
  month date not null check (month = date_trunc('month', month)::date and month >= date '2020-01-01'),
  amount_cents bigint not null check (amount_cents between 0 and 10000000000),
  note text check (note is null or char_length(note) <= 300),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, tenant_id) references public.marketing_campaigns (id, tenant_id) on delete set null (campaign_id)
);
create index marketing_spend_tenant_idx on public.marketing_spend (tenant_id, month);
create index marketing_spend_campaign_idx on public.marketing_spend (campaign_id);

-- ---------------------------------------------------------------- touches
-- Where a contact came from when they sent a form or booked: one row per form or booking,
-- or one added by hand for phone and walk-in leads.
create table public.marketing_touches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  contact_id uuid not null,
  lead_id uuid,
  appointment_id uuid,
  campaign_id uuid,
  kind text not null check (kind in ('form', 'booking', 'manual')),
  channel text not null check (app.marketing_channel_ok(channel)),
  utm_source text check (utm_source is null or char_length(utm_source) <= 100),
  utm_medium text check (utm_medium is null or char_length(utm_medium) <= 100),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) <= 100),
  utm_term text check (utm_term is null or char_length(utm_term) <= 100),
  utm_content text check (utm_content is null or char_length(utm_content) <= 100),
  -- gclid, gbraid, wbraid, fbclid, msclkid, ttclid: kept for sending results back to ad platforms later.
  click_ids jsonb not null default '{}'::jsonb check (jsonb_typeof(click_ids) = 'object'),
  landing_page text check (landing_page is null or char_length(landing_page) <= 500),
  referrer_host text check (referrer_host is null or char_length(referrer_host) <= 255),
  -- When the visitor landed (or the date entered by hand).
  occurred_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (contact_id, tenant_id) references public.contacts (id, tenant_id) on delete cascade,
  foreign key (lead_id, tenant_id) references public.leads (id, tenant_id) on delete set null (lead_id),
  foreign key (appointment_id, tenant_id) references public.appointments (id, tenant_id) on delete set null (appointment_id),
  foreign key (campaign_id, tenant_id) references public.marketing_campaigns (id, tenant_id) on delete set null (campaign_id)
);
create index marketing_touches_lead_idx on public.marketing_touches (lead_id, occurred_at);
create index marketing_touches_tenant_idx on public.marketing_touches (tenant_id, occurred_at);
create index marketing_touches_contact_idx on public.marketing_touches (contact_id);
create index marketing_touches_campaign_idx on public.marketing_touches (campaign_id);
create index marketing_touches_appointment_idx on public.marketing_touches (appointment_id);

-- ---------------------------------------------------------------- connections (used from M6 on)
-- One row per connected account (a Facebook Page, a Google Ads account...). Businesses see
-- the status; tokens live in integration_secrets, which only server code can read.
create table public.integration_connections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  provider text not null check (provider in ('meta', 'google_ads', 'google_business', 'google_search_console',
                                             'google_analytics', 'tiktok', 'email')),
  external_id text not null check (char_length(external_id) between 1 and 200),
  display_name text check (display_name is null or char_length(display_name) <= 200),
  scopes text[] not null default '{}' check (cardinality(scopes) <= 50),
  status text not null default 'active' check (status in ('active', 'needs_reauth', 'revoked', 'error')),
  last_error text check (last_error is null or char_length(last_error) <= 500),
  connected_by uuid references public.profiles (id) on delete set null,
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (tenant_id, provider, external_id)
);

-- Tokens, encrypted with AES-256-GCM by the app before they get here (key in the
-- INTEGRATIONS_ENCRYPTION_KEY env var, never in the database). No grants for signed-in users.
create table public.integration_secrets (
  connection_id uuid primary key references public.integration_connections (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  key_version integer not null default 1 check (key_version between 1 and 1000),
  ciphertext text not null check (char_length(ciphertext) between 20 and 20000),
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

-- One-time OAuth "state" values, so a callback can only finish a sign-in this app started.
create table public.oauth_states (
  state_hash text primary key check (state_hash ~ '^[0-9a-f]{64}$'),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null check (char_length(provider) between 1 and 40),
  -- PKCE verifier, encrypted like the tokens.
  verifier_ciphertext text check (verifier_ciphertext is null or char_length(verifier_ciphertext) <= 1000),
  return_path text not null check (return_path ~ '^/app/' and char_length(return_path) <= 300),
  expires_at timestamptz not null default now() + interval '10 minutes',
  created_at timestamptz not null default now()
);
create index oauth_states_expires_idx on public.oauth_states (expires_at);

-- ---------------------------------------------------------------- stamps and audit
create function app.marketing_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if tg_table_name in ('marketing_campaigns', 'campaign_links', 'marketing_spend', 'marketing_touches') then
      new.created_by := coalesce(auth.uid(), new.created_by);
    end if;
    if tg_table_name = 'campaign_links' then
      -- A link belongs to its campaign's business.
      new.tenant_id := (select c.tenant_id from public.marketing_campaigns c where c.id = new.campaign_id);
    end if;
  else
    if tg_table_name in ('marketing_campaigns', 'marketing_spend') then
      new.created_by := old.created_by;
      new.created_at := old.created_at;
      new.tenant_id := old.tenant_id;
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

create trigger marketing_campaigns_stamp before insert or update on public.marketing_campaigns
  for each row execute function app.marketing_stamp();
create trigger campaign_links_stamp before insert on public.campaign_links
  for each row execute function app.marketing_stamp();
create trigger marketing_spend_stamp before insert or update on public.marketing_spend
  for each row execute function app.marketing_stamp();
create trigger marketing_touches_stamp before insert on public.marketing_touches
  for each row execute function app.marketing_stamp();
create trigger marketing_settings_stamp before update on public.marketing_settings
  for each row execute function app.marketing_stamp();
create trigger integration_connections_stamp before update on public.integration_connections
  for each row execute function app.marketing_stamp();

-- Money entered and account connections are always in the audit log, whoever changes them.
create function app.marketing_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; act text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_table_name = 'marketing_spend' then
    act := case tg_op when 'INSERT' then 'marketing.spend_added' when 'DELETE' then 'marketing.spend_deleted' else 'marketing.spend_changed' end;
    perform app.audit(act, r.tenant_id, 'marketing_spend', r.id::text,
      jsonb_build_object('channel', r.channel, 'month', r.month, 'amount_cents', r.amount_cents,
                         'previous_cents', case when tg_op = 'UPDATE' then old.amount_cents end));
  elsif tg_table_name = 'integration_connections' then
    if tg_op = 'UPDATE' and old.status is not distinct from new.status then return null; end if;
    act := case tg_op when 'INSERT' then 'integration.connected' when 'DELETE' then 'integration.removed' else 'integration.status_changed' end;
    perform app.audit(act, r.tenant_id, 'integration', r.id::text,
      jsonb_build_object('provider', r.provider, 'status', r.status));
  elsif tg_table_name = 'marketing_campaigns' then
    if tg_op = 'UPDATE' and old.status is not distinct from new.status then return null; end if;
    act := case tg_op when 'INSERT' then 'campaign.created' when 'DELETE' then 'campaign.deleted' else 'campaign.status_changed' end;
    perform app.audit(act, r.tenant_id, 'campaign', r.id::text, jsonb_build_object('name', r.name, 'status', r.status));
  end if;
  return null;
end $$;

create trigger marketing_spend_audit after insert or update or delete on public.marketing_spend
  for each row execute function app.marketing_audit();
create trigger integration_connections_audit after insert or update or delete on public.integration_connections
  for each row execute function app.marketing_audit();
create trigger marketing_campaigns_audit after insert or update or delete on public.marketing_campaigns
  for each row execute function app.marketing_audit();

-- ---------------------------------------------------------------- row level security
alter table public.marketing_settings enable row level security;
alter table public.marketing_campaigns enable row level security;
alter table public.campaign_links enable row level security;
alter table public.marketing_spend enable row level security;
alter table public.marketing_touches enable row level security;
alter table public.integration_connections enable row level security;
alter table public.integration_secrets enable row level security;
alter table public.oauth_states enable row level security;
alter table public.marketing_settings force row level security;
alter table public.marketing_campaigns force row level security;
alter table public.campaign_links force row level security;
alter table public.marketing_spend force row level security;
alter table public.marketing_touches force row level security;
alter table public.integration_connections force row level security;
alter table public.integration_secrets force row level security;
alter table public.oauth_states force row level security;

create policy marketing_settings_select on public.marketing_settings for select to authenticated using (app.can_read(tenant_id));
create policy marketing_settings_insert on public.marketing_settings for insert to authenticated with check (app.can_write(tenant_id, 'admin'));
create policy marketing_settings_update on public.marketing_settings for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));

-- Staff run campaigns; owners and admins delete them.
create policy marketing_campaigns_select on public.marketing_campaigns for select to authenticated using (app.can_read(tenant_id));
create policy marketing_campaigns_insert on public.marketing_campaigns for insert to authenticated with check (app.can_write(tenant_id));
create policy marketing_campaigns_update on public.marketing_campaigns for update to authenticated
  using (app.can_write(tenant_id)) with check (app.can_write(tenant_id));
create policy marketing_campaigns_delete on public.marketing_campaigns for delete to authenticated using (app.can_write(tenant_id, 'admin'));

create policy campaign_links_select on public.campaign_links for select to authenticated using (app.can_read(tenant_id));
create policy campaign_links_insert on public.campaign_links for insert to authenticated with check (app.can_write(tenant_id));
create policy campaign_links_delete on public.campaign_links for delete to authenticated using (app.can_write(tenant_id));

-- Money: owners and admins only write it.
create policy marketing_spend_select on public.marketing_spend for select to authenticated using (app.can_read(tenant_id));
create policy marketing_spend_insert on public.marketing_spend for insert to authenticated with check (app.can_write(tenant_id, 'admin'));
create policy marketing_spend_update on public.marketing_spend for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));
create policy marketing_spend_delete on public.marketing_spend for delete to authenticated using (app.can_write(tenant_id, 'admin'));

-- Website touches come in through marketing_record_touch() (service role). Staff may add one by
-- hand (a phone lead from a flyer) and remove hand-made ones.
create policy marketing_touches_select on public.marketing_touches for select to authenticated using (app.can_read(tenant_id));
create policy marketing_touches_insert on public.marketing_touches for insert to authenticated
  with check (app.can_write(tenant_id) and kind = 'manual');
create policy marketing_touches_delete on public.marketing_touches for delete to authenticated
  using (app.can_write(tenant_id) and kind = 'manual');

-- Connections are made and changed only by server code (service role) after OAuth.
create policy integration_connections_select on public.integration_connections for select to authenticated using (app.can_read(tenant_id));
-- integration_secrets and oauth_states: no policies, so nobody but the service role can touch them.

revoke all on public.integration_secrets, public.oauth_states from anon, authenticated;
revoke insert, update, delete on public.integration_connections from anon, authenticated;
revoke update on public.marketing_touches, public.campaign_links from anon, authenticated;

-- ---------------------------------------------------------------- website touches
-- Saves where a website visitor came from, after their form or booking went through.
-- Service role only. The site decides the business; the contact, lead or appointment must
-- belong to it. Returns the touch id, or null when there is nothing to attach it to.
create function public.marketing_record_touch(
  p_site uuid, p_kind text, p_contact uuid, p_lead uuid, p_appointment uuid, p_touch jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
  v_contact uuid := p_contact;
  v_lead uuid := p_lead;
  t jsonb := case when jsonb_typeof(p_touch) = 'object' then p_touch else '{}'::jsonb end;
  ids jsonb := '{}'::jsonb;
  k text;
  v_ref text;
  v_at timestamptz;
  v_campaign_slug text;
  v_id uuid;
  clip constant text := '^[[:print:]]{1,100}$';
begin
  if not app.is_service_role() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_kind not in ('form', 'booking') then
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  select s.tenant_id into v_tenant from public.sites s where s.id = p_site;
  if v_tenant is null then return null; end if;

  if p_appointment is not null then
    select a.contact_id, coalesce(v_lead, a.lead_id) into v_contact, v_lead
      from public.appointments a where a.id = p_appointment and a.tenant_id = v_tenant;
    if v_contact is null then return null; end if;
  end if;
  if v_contact is null or not exists (select 1 from public.contacts c where c.id = v_contact and c.tenant_id = v_tenant) then
    return null;
  end if;
  if v_lead is not null and not exists (select 1 from public.leads l where l.id = v_lead and l.tenant_id = v_tenant) then
    v_lead := null;
  end if;

  foreach k in array array['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'ttclid'] loop
    if jsonb_typeof(t -> k) = 'string' and (t ->> k) ~ '^[A-Za-z0-9._~-]+$' and char_length(t ->> k) <= 300 then
      ids := ids || jsonb_build_object(k, t ->> k);
    end if;
  end loop;

  v_ref := lower(nullif(t ->> 'referrer_host', ''));
  if v_ref is not null and (v_ref !~ '^[a-z0-9.-]+$' or char_length(v_ref) > 255) then v_ref := null; end if;

  -- The visitor's landing time, from their browser: kept within the last 90 days.
  begin
    v_at := (t ->> 'landed_at')::timestamptz;
  exception when others then
    v_at := null;
  end;
  v_at := least(now(), greatest(coalesce(v_at, now()), now() - interval '90 days'));

  v_campaign_slug := lower(nullif(trim(t ->> 'utm_campaign'), ''));

  insert into public.marketing_touches (tenant_id, contact_id, lead_id, appointment_id, campaign_id, kind, channel,
    utm_source, utm_medium, utm_campaign, utm_term, utm_content, click_ids, landing_page, referrer_host, occurred_at)
  values (
    v_tenant, v_contact, v_lead, p_appointment,
    (select c.id from public.marketing_campaigns c where c.tenant_id = v_tenant and c.slug = v_campaign_slug),
    p_kind,
    app.marketing_channel(t ->> 'utm_medium', t ->> 'utm_source', v_ref, ids),
    case when (t ->> 'utm_source') ~ clip then t ->> 'utm_source' end,
    case when (t ->> 'utm_medium') ~ clip then t ->> 'utm_medium' end,
    case when (t ->> 'utm_campaign') ~ clip then t ->> 'utm_campaign' end,
    case when (t ->> 'utm_term') ~ clip then t ->> 'utm_term' end,
    case when (t ->> 'utm_content') ~ clip then t ->> 'utm_content' end,
    ids,
    case when (t ->> 'landing_page') ~ '^/[[:print:]]*$' and char_length(t ->> 'landing_page') <= 500 then t ->> 'landing_page' end,
    v_ref, v_at)
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.marketing_record_touch(uuid, text, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.marketing_record_touch(uuid, text, uuid, uuid, uuid, jsonb) to service_role;

-- A new campaign picks up earlier touches that already carried its utm_campaign value.
create function app.marketing_claim_touches() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or old.slug is distinct from new.slug then
    update public.marketing_touches set campaign_id = new.id
      where tenant_id = new.tenant_id and campaign_id is null and lower(utm_campaign) = new.slug;
  end if;
  return null;
end $$;
create trigger marketing_campaigns_claim after insert or update of slug on public.marketing_campaigns
  for each row execute function app.marketing_claim_touches();

-- ---------------------------------------------------------------- report
-- Leads created in the period, each credited to one touch (first or last within the window),
-- with bookings, wins, won value and spend, by campaign and by channel. Everyone on the team
-- may read it; it holds no personal data.
create function public.marketing_report(p_tenant uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_window integer;
  v_model text;
  result jsonb;
begin
  if not (app.is_service_role() or app.can_read(p_tenant)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  select coalesce(ms.attribution_window_days, 30), coalesce(ms.attribution_model, 'last')
    into v_window, v_model
    from (select 1) x left join public.marketing_settings ms on ms.tenant_id = p_tenant;

  with
  new_leads as (
    select l.id, l.source, l.value_cents, l.created_at, st.kind as stage_kind
    from public.leads l join public.pipeline_stages st on st.id = l.stage_id
    where l.tenant_id = p_tenant and l.created_at >= p_from and l.created_at < p_to
  ),
  credited as (
    select nl.*, t.campaign_id,
      coalesce(t.channel, case nl.source when 'phone' then 'offline' when 'referral' then 'referral' else 'untracked' end) as channel,
      (t.id is not null) as tracked,
      exists (select 1 from public.appointments a
              where a.lead_id = nl.id and a.tenant_id = p_tenant and a.status <> 'cancelled') as booked
    from new_leads nl
    left join lateral (
      select mt.id, mt.channel, mt.campaign_id from public.marketing_touches mt
      where mt.tenant_id = p_tenant and mt.lead_id = nl.id
        and mt.occurred_at >= nl.created_at - make_interval(days => v_window)
        and mt.occurred_at <= nl.created_at + interval '5 minutes'
      order by case when v_model = 'first' then mt.occurred_at end asc,
               case when v_model = 'last' then mt.occurred_at end desc,
               mt.created_at
      limit 1
    ) t on true
  ),
  -- Spend entered per month, prorated to the days of the period that fall in that month.
  spend as (
    select sp.campaign_id, sp.channel,
      round(sp.amount_cents *
        greatest(0, extract(epoch from least(sp.month + interval '1 month', p_to) - greatest(sp.month::timestamptz, p_from)))
        / extract(epoch from (sp.month + interval '1 month') - sp.month::timestamptz))::bigint as cents
    from public.marketing_spend sp
    where sp.tenant_id = p_tenant and sp.month < p_to and sp.month + interval '1 month' > p_from
  ),
  by_campaign as (
    select c.id, c.name, c.slug, c.status, c.channel, c.goal, c.budget_cents, c.starts_on, c.ends_on,
      (select count(*) from credited x where x.campaign_id = c.id) as leads,
      (select count(*) from credited x where x.campaign_id = c.id and x.booked) as booked,
      (select count(*) from credited x where x.campaign_id = c.id and x.stage_kind = 'won') as won,
      (select coalesce(sum(x.value_cents), 0) from credited x where x.campaign_id = c.id and x.stage_kind = 'won') as revenue_cents,
      (select coalesce(sum(s.cents), 0) from spend s where s.campaign_id = c.id) as spend_cents
    from public.marketing_campaigns c where c.tenant_id = p_tenant
  ),
  channels as (
    select ch as channel,
      (select count(*) from credited x where x.channel = ch) as leads,
      (select count(*) from credited x where x.channel = ch and x.booked) as booked,
      (select count(*) from credited x where x.channel = ch and x.stage_kind = 'won') as won,
      (select coalesce(sum(x.value_cents), 0) from credited x where x.channel = ch and x.stage_kind = 'won') as revenue_cents,
      (select coalesce(sum(s.cents), 0) from spend s where s.channel = ch) as spend_cents
    from (select channel as ch from credited union select channel from spend) u
  )
  select jsonb_build_object(
    'window_days', v_window,
    'model', v_model,
    'totals', jsonb_build_object(
      'leads', (select count(*) from credited),
      'tracked_leads', (select count(*) from credited where tracked),
      'booked', (select count(*) from credited where booked),
      'won', (select count(*) from credited where stage_kind = 'won'),
      'revenue_cents', (select coalesce(sum(value_cents), 0) from credited where stage_kind = 'won'),
      'spend_cents', (select coalesce(sum(cents), 0) from spend),
      'active_campaigns', (select count(*) from public.marketing_campaigns where tenant_id = p_tenant and status = 'active')),
    'campaigns', coalesce((select jsonb_agg(to_jsonb(b) order by b.status = 'active' desc, b.leads desc, b.name)
                           from by_campaign b
                           where b.status in ('active', 'paused') or b.leads > 0 or b.spend_cents > 0), '[]'::jsonb),
    'channels', coalesce((select jsonb_agg(to_jsonb(c) order by c.leads desc, c.spend_cents desc, c.channel)
                          from channels c), '[]'::jsonb))
  into result;
  return result;
end $$;

revoke all on function public.marketing_report(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.marketing_report(uuid, timestamptz, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------- earlier website leads
-- Leads from the website form already kept their UTM tags; turn them into touches so the
-- reports start with history.
insert into public.marketing_touches (tenant_id, contact_id, lead_id, kind, channel, utm_source, utm_medium,
  utm_campaign, utm_term, utm_content, click_ids, landing_page, referrer_host, occurred_at)
select l.tenant_id, l.contact_id, l.id, 'form',
  app.marketing_channel(l.utm ->> 'utm_medium', l.utm ->> 'utm_source',
    lower(substring(l.utm ->> 'referrer' from '^https?://([^/:?#]+)')),
    case when l.utm ? 'gclid' then jsonb_build_object('gclid', l.utm ->> 'gclid') else '{}'::jsonb end),
  left(l.utm ->> 'utm_source', 100), left(l.utm ->> 'utm_medium', 100), left(l.utm ->> 'utm_campaign', 100),
  left(l.utm ->> 'utm_term', 100), left(l.utm ->> 'utm_content', 100),
  case when l.utm ? 'gclid' then jsonb_build_object('gclid', l.utm ->> 'gclid') else '{}'::jsonb end,
  case when l.source_page ~ '^/' then left(l.source_page, 500) end,
  left(lower(substring(l.utm ->> 'referrer' from '^https?://([^/:?#]+)')), 255),
  l.created_at
from public.leads l
where l.source = 'website'
  and not exists (select 1 from public.marketing_touches t where t.lead_id = l.id);

-- ---------------------------------------------------------------- audit names
-- Adds campaign.*, marketing.* and integration.* to the names the app may record.
create or replace function public.record_audit_event(p_tenant uuid, p_action text, p_target_type text default null,
  p_target_id text default null, p_metadata jsonb default '{}'::jsonb, p_impersonation uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_action !~ '^(site|page|media|business|contact|lead|pipeline|task|appointment|service|sms|automation|campaign|marketing|integration)\.[a-z_]+$' then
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
