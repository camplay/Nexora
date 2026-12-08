-- Centralized AI, phase A: customer-funded credits.
--
-- Every AI request reserves the business's credits here BEFORE Claude is called, and is
-- settled here afterwards at the real token cost. The charge can never exceed the hold, and
-- a hold can never exceed the credits the business has (paid monthly allowance plus paid
-- credit packs), so AI use is always funded by the customer.
--
-- Units: 1 credit = 1,000 units = $0.01 of Nexora AI value, so 1 unit = 10 micro-dollars.
-- Credits charged = provider cost x markup (platform_flags.ai_markup, default 3), at least
-- 0.1 credit (100 units) for any request that Anthropic billed.
--
-- What changes for existing objects:
--  * ai_usage stays the one record of every AI request (including refused ones) and gains
--    status, token-type, credit and timing columns. Its provider cost moves to the
--    admin-only ai_provider_costs table, so businesses can no longer read Nexora's costs.
--  * record_ai_usage() and ai_spend_this_month() are removed: tenant admins could write
--    usage rows with any cost. All writes now go through the functions below.

-- ---------------------------------------------------------------- reference data
create table public.platform_flags (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,60}$'),
  value jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index platform_flags_updated_by_idx on public.platform_flags (updated_by);
insert into public.platform_flags (key, value) values
  ('ai_enabled', 'true'),
  ('ai_markup', '3'),
  ('ai_min_units', '100');

-- Subscription plans. Phase B (Stripe billing) adds price ids to this same table.
create table public.plans (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  ai_monthly_units bigint not null check (ai_monthly_units >= 0),
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.plans (key, name, ai_monthly_units, position) values
  ('starter', 'Starter', 300000, 1),
  ('growth', 'Growth', 1500000, 2),
  ('pro', 'Pro', 5000000, 3);

create table public.ai_features (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label text not null,
  min_role public.member_role not null default 'admin',
  background_allowed boolean not null default false,
  -- Most requests one business may make for this feature in 24 hours.
  daily_limit integer check (daily_limit > 0),
  created_at timestamptz not null default now()
);
insert into public.ai_features (key, label, min_role, daily_limit) values
  ('site_generate', 'Build a website with AI', 'admin', 10),
  ('field_rewrite', 'Rewrite with AI', 'admin', null),
  ('seo_suggest', 'SEO suggestions', 'admin', null),
  ('alt_text', 'Photo descriptions', 'admin', null);

-- Provider list prices in US dollars per million tokens. A price change is a new row with
-- a later effective_from, so past requests keep the price they were billed at.
-- min_prompt_tokens > 0 is a long-prompt tier (Claude Haiku 5.5 over 100,000 tokens).
create table public.ai_model_prices (
  id bigint generated always as identity primary key,
  provider text not null default 'anthropic' check (provider in ('anthropic')),
  model text not null check (length(model) <= 60),
  min_prompt_tokens integer not null default 0 check (min_prompt_tokens >= 0),
  input_usd numeric(10, 4) not null check (input_usd >= 0),
  cache_write_5m_usd numeric(10, 4) not null check (cache_write_5m_usd >= 0),
  cache_write_1h_usd numeric(10, 4) not null check (cache_write_1h_usd >= 0),
  cache_read_usd numeric(10, 4) not null check (cache_read_usd >= 0),
  output_usd numeric(10, 4) not null check (output_usd >= 0),
  web_search_usd_per_1k numeric(10, 4) not null default 10 check (web_search_usd_per_1k >= 0),
  effective_from timestamptz not null,
  source_url text,
  created_at timestamptz not null default now(),
  unique (provider, model, min_prompt_tokens, effective_from)
);
-- https://platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-08.
insert into public.ai_model_prices
  (model, min_prompt_tokens, input_usd, cache_write_5m_usd, cache_write_1h_usd, cache_read_usd, output_usd, effective_from, source_url)
values
  ('claude-opus-5-5', 0, 4, 5, 8, 0.20, 20, '2026-01-01', 'https://platform.claude.com/docs/en/about-claude/pricing'),
  ('claude-sonnet-5-5', 0, 2, 2.50, 4, 0.10, 10, '2026-01-01', 'https://platform.claude.com/docs/en/about-claude/pricing'),
  ('claude-haiku-5-5', 0, 0.10, 0.125, 0.20, 0.01, 0.50, '2026-01-01', 'https://platform.claude.com/docs/en/about-claude/pricing'),
  ('claude-haiku-5-5', 100001, 0.50, 0.625, 1, 0.05, 2.50, '2026-01-01', 'https://platform.claude.com/docs/en/about-claude/pricing');

-- ---------------------------------------------------------------- per-business state
create table public.ai_settings (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  -- The business's own switch. Owners and admins can turn it off; only owners turn it on.
  enabled boolean not null default true,
  disabled_by uuid references public.profiles (id) on delete set null,
  disabled_at timestamptz,
  -- Nexora's switch for this business; the business can't clear it.
  platform_disabled boolean not null default false,
  platform_disabled_reason text check (length(platform_disabled_reason) <= 500),
  -- Per-feature switches: {"site_generate": false} turns one feature off.
  features jsonb not null default '{}'::jsonb check (jsonb_typeof(features) = 'object'),
  warning_levels integer[] not null default '{50,80,100}',
  -- Set when a refund or dispute removed credits that were already spent.
  billing_hold boolean not null default false,
  updated_at timestamptz not null default now()
);
create index ai_settings_disabled_by_idx on public.ai_settings (disabled_by);

create table public.ai_wallets (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  plan_key text references public.plans (key),
  -- What is left of this period's allowance.
  allowance_units bigint not null default 0 check (allowance_units >= 0),
  -- What this period's allowance started at (for "x of y used").
  period_granted_units bigint not null default 0 check (period_granted_units >= 0),
  period_start timestamptz,
  period_end timestamptz,
  period_source text check (period_source in ('stripe', 'manual')),
  -- Credits held for requests that are running now.
  held_units bigint not null default 0 check (held_units >= 0),
  warned_levels integer[] not null default '{}',
  updated_at timestamptz not null default now()
);
create index ai_wallets_plan_idx on public.ai_wallets (plan_key);

-- Credit packs, promotional grants and admin adjustments. Spent soonest-expiring first.
create table public.ai_credit_lots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  source text not null check (source in ('purchase', 'promotional', 'adjustment')),
  units_granted bigint not null check (units_granted > 0),
  units_left bigint not null check (units_left >= 0 and units_left <= units_granted),
  expires_at timestamptz not null,
  ref text check (length(ref) <= 200),
  note text check (length(note) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index ai_credit_lots_tenant_idx on public.ai_credit_lots (tenant_id, expires_at) where units_left > 0;
create index ai_credit_lots_created_by_idx on public.ai_credit_lots (created_by);
create unique index ai_credit_lots_ref_idx on public.ai_credit_lots (tenant_id, source, ref) where ref is not null;

-- ---------------------------------------------------------------- ai_usage: one row per request
alter table public.ai_usage drop constraint ai_usage_feature_check;
alter table public.ai_usage
  add constraint ai_usage_feature_fkey foreign key (feature) references public.ai_features (key),
  alter column input_tokens set default 0,
  alter column output_tokens set default 0,
  add column status text not null default 'succeeded'
    check (status in ('reserved', 'running', 'succeeded', 'failed', 'rejected', 'abandoned')),
  -- user: a signed-in member; system: webhooks and jobs; platform: a Nexora admin, paid by Nexora.
  add column actor_type text not null default 'user' check (actor_type in ('user', 'system', 'platform')),
  add column funding text not null default 'customer' check (funding in ('customer', 'internal')),
  add column provider text not null default 'anthropic',
  add column model_requested text check (length(model_requested) <= 60),
  add column prompt_version text check (length(prompt_version) <= 60),
  add column cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  add column cache_write_5m_tokens integer not null default 0 check (cache_write_5m_tokens >= 0),
  add column cache_write_1h_tokens integer not null default 0 check (cache_write_1h_tokens >= 0),
  add column web_searches integer not null default 0 check (web_searches >= 0),
  add column max_output_tokens integer not null default 0 check (max_output_tokens >= 0),
  add column reserved_units bigint not null default 0 check (reserved_units >= 0),
  add column credit_units bigint not null default 0 check (credit_units >= 0),
  -- Units the request cost beyond its hold (absorbed by Nexora). Should always be 0.
  add column uncovered_units bigint not null default 0 check (uncovered_units >= 0),
  add column reject_reason text check (length(reject_reason) <= 60),
  add column error_code text check (length(error_code) <= 60),
  add column provider_request_id text check (length(provider_request_id) <= 200),
  add column trigger_type text check (length(trigger_type) <= 60),
  add column trigger_id text check (length(trigger_id) <= 200),
  add column idempotency_key text check (length(idempotency_key) <= 200),
  add column impersonation_id uuid references public.admin_impersonations (id) on delete set null,
  add column started_at timestamptz,
  add column finished_at timestamptz,
  add column hold_expires_at timestamptz;
create unique index ai_usage_idempotency_idx on public.ai_usage (tenant_id, idempotency_key) where idempotency_key is not null;
create index ai_usage_open_idx on public.ai_usage (tenant_id, hold_expires_at) where status in ('reserved', 'running');
create index ai_usage_stale_idx on public.ai_usage (hold_expires_at) where status in ('reserved', 'running');
create index ai_usage_impersonation_idx on public.ai_usage (impersonation_id);

-- Provider cost: what Anthropic bills Nexora. Platform admins only.
create table public.ai_provider_costs (
  usage_id uuid primary key references public.ai_usage (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  model text not null,
  price_id bigint references public.ai_model_prices (id),
  -- True when the model that answered had no price and the requested model's was used.
  priced_by_fallback boolean not null default false,
  input_micro_usd bigint not null default 0,
  cache_write_micro_usd bigint not null default 0,
  cache_read_micro_usd bigint not null default 0,
  output_micro_usd bigint not null default 0,
  search_micro_usd bigint not null default 0,
  cost_micro_usd bigint not null check (cost_micro_usd >= 0),
  created_at timestamptz not null default now()
);
create index ai_provider_costs_tenant_idx on public.ai_provider_costs (tenant_id, created_at desc);
create index ai_provider_costs_price_idx on public.ai_provider_costs (price_id);

-- Existing rows predate credits: their cost moves to ai_provider_costs, and they are marked
-- as paid by Nexora.
insert into public.ai_provider_costs (usage_id, tenant_id, model, cost_micro_usd, created_at)
  select id, tenant_id, model, cost_micro_usd, created_at from public.ai_usage;
update public.ai_usage set funding = 'internal', model_requested = model, finished_at = created_at;
alter table public.ai_usage drop column cost_micro_usd;

drop function public.record_ai_usage(uuid, text, text, integer, integer, bigint, jsonb);
drop function public.ai_spend_this_month(uuid);

-- Append-only record of every credit movement.
create table public.ai_credit_ledger (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  kind text not null check (kind in ('allowance_grant', 'allowance_expire', 'lot_grant', 'lot_expire', 'lot_remove',
                                     'hold', 'release', 'charge', 'adjustment')),
  -- Signed: + adds to the bucket, - takes from it.
  units bigint not null,
  bucket text not null check (bucket in ('allowance', 'lot', 'held')),
  lot_id uuid references public.ai_credit_lots (id) on delete set null,
  usage_id uuid references public.ai_usage (id) on delete set null,
  ref text check (length(ref) <= 200),
  allowance_after bigint not null,
  lots_after bigint not null,
  held_after bigint not null,
  actor_id uuid references public.profiles (id) on delete set null,
  note text check (length(note) <= 500),
  created_at timestamptz not null default now()
);
create index ai_credit_ledger_tenant_idx on public.ai_credit_ledger (tenant_id, created_at desc);
create index ai_credit_ledger_lot_idx on public.ai_credit_ledger (lot_id);
create index ai_credit_ledger_usage_idx on public.ai_credit_ledger (usage_id);
create index ai_credit_ledger_actor_idx on public.ai_credit_ledger (actor_id);
create unique index ai_credit_ledger_grant_ref_idx on public.ai_credit_ledger (tenant_id, ref) where kind = 'allowance_grant' and ref is not null;

create function app.ai_ledger_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'the AI credit ledger cannot be changed' using errcode = '42501';
end $$;
create trigger ai_credit_ledger_no_update before update on public.ai_credit_ledger
  for each row execute function app.ai_ledger_append_only();

-- Every business gets a wallet and settings row.
create function app.ai_on_tenant_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ai_wallets (tenant_id) values (new.id) on conflict do nothing;
  insert into public.ai_settings (tenant_id) values (new.id) on conflict do nothing;
  return null;
end $$;
create trigger tenants_ai_rows after insert on public.tenants
  for each row execute function app.ai_on_tenant_created();
insert into public.ai_wallets (tenant_id) select id from public.tenants on conflict do nothing;
insert into public.ai_settings (tenant_id) select id from public.tenants on conflict do nothing;

-- ---------------------------------------------------------------- access
alter table public.platform_flags enable row level security;
alter table public.platform_flags force row level security;
alter table public.plans enable row level security;
alter table public.plans force row level security;
alter table public.ai_features enable row level security;
alter table public.ai_features force row level security;
alter table public.ai_model_prices enable row level security;
alter table public.ai_model_prices force row level security;
alter table public.ai_settings enable row level security;
alter table public.ai_settings force row level security;
alter table public.ai_wallets enable row level security;
alter table public.ai_wallets force row level security;
alter table public.ai_credit_lots enable row level security;
alter table public.ai_credit_lots force row level security;
alter table public.ai_provider_costs enable row level security;
alter table public.ai_provider_costs force row level security;
alter table public.ai_credit_ledger enable row level security;
alter table public.ai_credit_ledger force row level security;

revoke all on public.platform_flags, public.plans, public.ai_features, public.ai_model_prices, public.ai_settings,
  public.ai_wallets, public.ai_credit_lots, public.ai_provider_costs, public.ai_credit_ledger from anon, authenticated;
revoke update, delete, truncate on public.ai_credit_ledger from service_role;
grant select on public.platform_flags, public.plans, public.ai_features, public.ai_model_prices, public.ai_settings,
  public.ai_wallets, public.ai_credit_lots, public.ai_provider_costs, public.ai_credit_ledger to authenticated;
revoke insert, update, delete on public.ai_usage from anon, authenticated;

create policy platform_flags_select on public.platform_flags for select to authenticated using ((select app.is_platform_admin()));
create policy plans_select on public.plans for select to authenticated using (true);
create policy ai_features_select on public.ai_features for select to authenticated using (true);
create policy ai_model_prices_select on public.ai_model_prices for select to authenticated using ((select app.is_platform_admin()));
create policy ai_provider_costs_select on public.ai_provider_costs for select to authenticated using ((select app.is_platform_admin()));
create policy ai_settings_select on public.ai_settings for select to authenticated using (app.can_read(tenant_id));
create policy ai_wallets_select on public.ai_wallets for select to authenticated
  using ((select app.is_platform_admin()) or app.has_tenant_role(tenant_id, 'admin'));
create policy ai_credit_lots_select on public.ai_credit_lots for select to authenticated
  using ((select app.is_platform_admin()) or app.has_tenant_role(tenant_id, 'admin'));
create policy ai_credit_ledger_select on public.ai_credit_ledger for select to authenticated
  using ((select app.is_platform_admin()) or app.has_tenant_role(tenant_id, 'admin'));

-- Owners and admins see every request of their business; other members only their own.
drop policy ai_usage_select on public.ai_usage;
create policy ai_usage_select on public.ai_usage for select to authenticated using (
  (select app.is_platform_admin())
  or app.has_tenant_role(tenant_id, 'admin')
  or (user_id = (select auth.uid()) and app.has_tenant_role(tenant_id, 'viewer')));

-- ---------------------------------------------------------------- pricing helpers
create function app.ai_flag_numeric(p_key text, p_default numeric) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select (f.value #>> '{}')::numeric from public.platform_flags f where f.key = p_key), p_default)
$$;

-- The price row for a model, prompt size and time.
create function app.ai_price(p_model text, p_prompt_tokens bigint, p_at timestamptz) returns public.ai_model_prices
language sql stable security definer set search_path = '' as $$
  select p.* from public.ai_model_prices p
  where p.model = p_model and p.effective_from <= p_at and p.min_prompt_tokens <= greatest(p_prompt_tokens, 0)
  order by p.effective_from desc, p.min_prompt_tokens desc
  limit 1
$$;

-- Provider cost in micro-dollars: tokens x dollars per million tokens = micro-dollars.
create function app.ai_cost_parts(p public.ai_model_prices, p_input bigint, p_cache_5m bigint, p_cache_1h bigint,
  p_cache_read bigint, p_output bigint, p_searches bigint)
returns table (input_micro bigint, cache_write_micro bigint, cache_read_micro bigint, output_micro bigint, search_micro bigint, total bigint)
language sql immutable set search_path = '' as $$
  select ceil(p_input * p.input_usd)::bigint,
         ceil(p_cache_5m * p.cache_write_5m_usd + p_cache_1h * p.cache_write_1h_usd)::bigint,
         ceil(p_cache_read * p.cache_read_usd)::bigint,
         ceil(p_output * p.output_usd)::bigint,
         ceil(p_searches * p.web_search_usd_per_1k * 1000)::bigint,
         ceil(p_input * p.input_usd + p_cache_5m * p.cache_write_5m_usd + p_cache_1h * p.cache_write_1h_usd
              + p_cache_read * p.cache_read_usd + p_output * p.output_usd + p_searches * p.web_search_usd_per_1k * 1000)::bigint
$$;

-- Credits (in units) for a provider cost: cost x markup, 1 unit = 10 micro-dollars, with a minimum.
create function app.ai_units_for_cost(p_cost_micro bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select case when p_cost_micro <= 0 then 0
    else greatest(app.ai_flag_numeric('ai_min_units', 100)::bigint,
                  ceil(p_cost_micro * app.ai_flag_numeric('ai_markup', 3) / 10)::bigint) end
$$;

-- ---------------------------------------------------------------- wallet internals
create function app.ai_lots_left(p_tenant uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(units_left), 0)::bigint from public.ai_credit_lots
  where tenant_id = p_tenant and units_left > 0 and expires_at > now()
$$;

create function app.ai_ledger(p_tenant uuid, p_kind text, p_units bigint, p_bucket text, p_lot uuid, p_usage uuid,
  p_ref text, p_note text)
returns void
language plpgsql security definer set search_path = '' as $$
declare w public.ai_wallets;
begin
  select * into w from public.ai_wallets where tenant_id = p_tenant;
  insert into public.ai_credit_ledger (tenant_id, kind, units, bucket, lot_id, usage_id, ref,
    allowance_after, lots_after, held_after, actor_id, note)
  values (p_tenant, p_kind, p_units, p_bucket, p_lot, p_usage, p_ref,
    w.allowance_units, app.ai_lots_left(p_tenant), w.held_units, auth.uid(), p_note);
end $$;

-- Locks the business's wallet row; every credit change for one business runs one at a time.
create function app.ai_lock_wallet(p_tenant uuid) returns public.ai_wallets
language plpgsql security definer set search_path = '' as $$
declare w public.ai_wallets;
begin
  insert into public.ai_wallets (tenant_id) values (p_tenant) on conflict do nothing;
  select * into w from public.ai_wallets where tenant_id = p_tenant for update;
  return w;
end $$;

-- Takes units from the allowance first, then from lots soonest-expiring first.
-- Returns the units it could not cover (0 unless the balance rules were broken).
create function app.ai_take(p_tenant uuid, p_units bigint, p_usage uuid, p_kind text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  left_to_take bigint := p_units;
  from_allowance bigint;
  lot record;
  n bigint;
begin
  if p_units <= 0 then return 0; end if;
  select least(allowance_units, left_to_take) into from_allowance from public.ai_wallets where tenant_id = p_tenant;
  if from_allowance > 0 then
    update public.ai_wallets set allowance_units = allowance_units - from_allowance, updated_at = now() where tenant_id = p_tenant;
    left_to_take := left_to_take - from_allowance;
    perform app.ai_ledger(p_tenant, p_kind, -from_allowance, 'allowance', null, p_usage, null, p_note);
  end if;
  for lot in
    -- Unexpired lots first; lots that expired but still back an open hold (the nightly
    -- sweep leaves those) come last.
    select id, units_left from public.ai_credit_lots
    where tenant_id = p_tenant and units_left > 0
    order by (expires_at <= now()), expires_at, created_at
    for update
  loop
    exit when left_to_take <= 0;
    n := least(lot.units_left, left_to_take);
    update public.ai_credit_lots set units_left = units_left - n where id = lot.id;
    left_to_take := left_to_take - n;
    perform app.ai_ledger(p_tenant, p_kind, -n, 'lot', lot.id, p_usage, null, p_note);
  end loop;
  return left_to_take;
end $$;

-- Closes an open request: prices its tokens, charges at most its hold, releases the rest,
-- records the provider cost. Used by ai_settle and by the stale-hold sweep.
create function app.ai_close(p_usage uuid, p_status text, p_model text, p_input bigint, p_output bigint,
  p_cache_read bigint, p_cache_5m bigint, p_cache_1h bigint, p_searches bigint, p_error text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  u public.ai_usage;
  price public.ai_model_prices;
  by_fallback boolean := false;
  parts record;
  units bigint := 0;
  charge bigint := 0;
  uncovered bigint := 0;
  billed boolean;
begin
  select * into u from public.ai_usage where id = p_usage for update;
  if not found then raise exception 'AI request not found' using errcode = 'P0002'; end if;
  if u.status not in ('reserved', 'running') then
    return jsonb_build_object('credit_units', u.credit_units, 'status', u.status, 'already_closed', true);
  end if;
  perform app.ai_lock_wallet(u.tenant_id);

  billed := coalesce(p_input, 0) + coalesce(p_output, 0) + coalesce(p_cache_read, 0) + coalesce(p_cache_5m, 0)
            + coalesce(p_cache_1h, 0) + coalesce(p_searches, 0) > 0;
  if billed then
    price := app.ai_price(coalesce(p_model, u.model_requested),
      coalesce(p_input, 0) + coalesce(p_cache_read, 0) + coalesce(p_cache_5m, 0) + coalesce(p_cache_1h, 0), u.created_at);
    if price.id is null then
      -- An unknown model answered: price it as the model that was asked for, and flag it.
      price := app.ai_price(u.model_requested,
        coalesce(p_input, 0) + coalesce(p_cache_read, 0) + coalesce(p_cache_5m, 0) + coalesce(p_cache_1h, 0), u.created_at);
      by_fallback := true;
    end if;
    if price.id is null then raise exception 'no price for model %', u.model_requested using errcode = '22023'; end if;
    select * into parts from app.ai_cost_parts(price, coalesce(p_input, 0), coalesce(p_cache_5m, 0), coalesce(p_cache_1h, 0),
      coalesce(p_cache_read, 0), coalesce(p_output, 0), coalesce(p_searches, 0));
    units := app.ai_units_for_cost(parts.total);
  end if;

  if u.funding = 'customer' then
    charge := least(units, u.reserved_units);
    uncovered := units - charge;
    update public.ai_wallets set held_units = held_units - u.reserved_units, updated_at = now() where tenant_id = u.tenant_id;
    perform app.ai_ledger(u.tenant_id, 'release', -u.reserved_units, 'held', null, u.id, null, null);
    -- The hold guaranteed these units exist; ai_take only returns > 0 if that rule was broken.
    uncovered := uncovered + app.ai_take(u.tenant_id, charge, u.id, 'charge', null);
    charge := units - uncovered;
  else
    charge := units;  -- recorded for reporting; paid by Nexora, not taken from the business
  end if;

  update public.ai_usage set
    status = p_status,
    model = coalesce(p_model, u.model_requested),
    input_tokens = coalesce(p_input, 0),
    output_tokens = coalesce(p_output, 0),
    cache_read_tokens = coalesce(p_cache_read, 0),
    cache_write_5m_tokens = coalesce(p_cache_5m, 0),
    cache_write_1h_tokens = coalesce(p_cache_1h, 0),
    web_searches = coalesce(p_searches, 0),
    credit_units = charge,
    uncovered_units = uncovered,
    error_code = coalesce(left(p_error, 60), u.error_code),
    finished_at = now()
  where id = u.id;

  if billed then
    insert into public.ai_provider_costs (usage_id, tenant_id, model, price_id, priced_by_fallback, input_micro_usd,
      cache_write_micro_usd, cache_read_micro_usd, output_micro_usd, search_micro_usd, cost_micro_usd)
    values (u.id, u.tenant_id, coalesce(p_model, u.model_requested), price.id, by_fallback, parts.input_micro,
      parts.cache_write_micro, parts.cache_read_micro, parts.output_micro, parts.search_micro, parts.total);
  end if;
  return jsonb_build_object('credit_units', charge, 'status', p_status, 'already_closed', false);
end $$;

-- Requests whose hold ran out without being settled (the server stopped mid-request).
-- Started ones are charged for their known input plus the full output limit, because
-- Anthropic may have billed them; ones that never started are released in full.
create function app.ai_expire_stale(p_tenant uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select id, status, model_requested, input_tokens, cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, max_output_tokens
    from public.ai_usage
    where status in ('reserved', 'running') and hold_expires_at < now()
      and (p_tenant is null or tenant_id = p_tenant)
    order by hold_expires_at
    limit 200
    for update skip locked
  loop
    if r.status = 'running' then
      perform app.ai_close(r.id, 'abandoned', r.model_requested, r.input_tokens, r.max_output_tokens,
        r.cache_read_tokens, r.cache_write_5m_tokens, r.cache_write_1h_tokens, 0, 'abandoned');
    else
      perform app.ai_close(r.id, 'abandoned', r.model_requested, 0, 0, 0, 0, 0, 0, 'abandoned');
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Is this a server call made with the service-role key?
create function app.is_service_role() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
$$;

-- ---------------------------------------------------------------- reserve
-- Called before every AI request. Checks switches, permissions, limits and balance, then
-- holds the worst-case credits and logs the request. Refusals are logged too and returned
-- as {ok: false, reason}; Claude must not be called unless ok is true.
--
-- Signed-in members call it with their own session (their membership and role are checked
-- here). Background jobs call it with the service role (feature must allow background use).
create function public.ai_reserve(
  p_tenant uuid,
  p_feature text,
  p_model text,
  p_input_tokens integer,
  p_max_output_tokens integer,
  p_max_searches integer default 0,
  p_idempotency_key text default null,
  p_trigger_type text default null,
  p_trigger_id text default null,
  p_prompt_version text default null,
  p_timeout_seconds integer default 120,
  p_impersonation uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  f public.ai_features;
  s public.ai_settings;
  w public.ai_wallets;
  t public.tenants;
  me uuid := auth.uid();
  actor text;
  fund text;
  reason text;
  price public.ai_model_prices;
  worst bigint;
  units bigint;
  available bigint;
  existing uuid;
  new_id uuid;
begin
  if p_input_tokens is null or p_input_tokens < 0 or p_max_output_tokens is null or p_max_output_tokens < 1
     or p_max_output_tokens > 128000 or coalesce(p_max_searches, 0) < 0 or coalesce(p_max_searches, 0) > 50
     or p_timeout_seconds is null or p_timeout_seconds < 5 or p_timeout_seconds > 900 then
    raise exception 'invalid AI request limits' using errcode = '22023';
  end if;
  select * into f from public.ai_features where key = p_feature;
  if not found then raise exception 'unknown AI feature' using errcode = '22023'; end if;
  select * into t from public.tenants where id = p_tenant;
  if not found then raise exception 'not authorized' using errcode = '42501'; end if;

  -- Who is asking, and who pays.
  if me is not null then
    if app.has_tenant_role(p_tenant, 'viewer') then
      if not app.can_write(p_tenant, f.min_role) then raise exception 'not authorized' using errcode = '42501'; end if;
      actor := 'user'; fund := 'customer';
    elsif app.is_platform_admin() then
      actor := 'platform'; fund := 'internal';
    else
      raise exception 'not authorized' using errcode = '42501';
    end if;
    if p_impersonation is not null and not exists (
      select 1 from public.admin_impersonations i where i.id = p_impersonation and i.admin_id = me and i.tenant_id = p_tenant) then
      raise exception 'invalid impersonation' using errcode = '42501';
    end if;
  elsif app.is_service_role() then
    if not f.background_allowed then raise exception 'feature not allowed in the background' using errcode = '42501'; end if;
    actor := 'system'; fund := 'customer';
  else
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_idempotency_key is not null then
    select id into existing from public.ai_usage where tenant_id = p_tenant and idempotency_key = p_idempotency_key;
    if found then return jsonb_build_object('ok', false, 'reason', 'duplicate', 'usage_id', existing); end if;
  end if;

  -- Close holds left behind by requests that never finished, before counting balances.
  perform app.ai_expire_stale(p_tenant);
  w := app.ai_lock_wallet(p_tenant);
  select * into s from public.ai_settings where tenant_id = p_tenant;

  price := app.ai_price(p_model, ceil(p_input_tokens * 1.25)::bigint, now());
  if price.id is null then raise exception 'no price for model %', p_model using errcode = '22023'; end if;
  -- Worst case: every input token at the dearer of input and cache-write prices, the full
  -- output limit, every search allowed.
  worst := ceil(p_input_tokens * greatest(price.input_usd, price.cache_write_5m_usd)
                + p_max_output_tokens * price.output_usd
                + coalesce(p_max_searches, 0) * price.web_search_usd_per_1k * 1000)::bigint;
  units := app.ai_units_for_cost(worst);
  available := w.allowance_units + app.ai_lots_left(p_tenant) - w.held_units;

  reason := case
    when coalesce((select (value #>> '{}')::boolean from public.platform_flags where key = 'ai_enabled'), true) = false then 'ai_off_platform'
    when s.platform_disabled then 'ai_off_platform'
    when t.status <> 'active' then 'business_inactive'
    when not s.enabled then 'ai_off'
    when coalesce((s.features ->> p_feature)::boolean, true) = false then 'feature_off'
    when actor = 'system' and s.billing_hold then 'billing_hold'
    when me is not null and (select count(*) from public.ai_usage
           where tenant_id = p_tenant and user_id = me and created_at > now() - interval '1 minute' and status <> 'rejected') >= 20 then 'rate_limited'
    when (select count(*) from public.ai_usage
           where tenant_id = p_tenant and created_at > now() - interval '1 minute' and status <> 'rejected') >= 60 then 'rate_limited'
    when (select count(*) from public.ai_usage
           where tenant_id = p_tenant and created_at > now() - interval '1 day' and status <> 'rejected') >= 2000 then 'daily_limit'
    when f.daily_limit is not null and (select count(*) from public.ai_usage
           where tenant_id = p_tenant and feature = p_feature and created_at > now() - interval '1 day' and status <> 'rejected') >= f.daily_limit then 'daily_limit'
    when (select count(*) from public.ai_usage where tenant_id = p_tenant and status in ('reserved', 'running')) >= 4 then 'busy'
    when fund = 'customer' and units > available then 'insufficient_credits'
    else null end;

  insert into public.ai_usage (tenant_id, user_id, feature, model, model_requested, status, actor_type, funding,
    prompt_version, max_output_tokens, reserved_units, reject_reason, trigger_type, trigger_id, idempotency_key,
    impersonation_id, hold_expires_at, finished_at)
  values (p_tenant, me, p_feature, p_model, p_model, case when reason is null then 'reserved' else 'rejected' end, actor, fund,
    p_prompt_version, p_max_output_tokens, case when reason is null and fund = 'customer' then units else 0 end, reason,
    p_trigger_type, p_trigger_id, p_idempotency_key, p_impersonation,
    now() + make_interval(secs => p_timeout_seconds + 90), case when reason is null then null else now() end)
  returning id into new_id;

  if reason is not null then
    return jsonb_build_object('ok', false, 'reason', reason, 'usage_id', new_id,
      'needed_units', units, 'available_units', greatest(available, 0));
  end if;
  if fund = 'customer' then
    update public.ai_wallets set held_units = held_units + units, updated_at = now() where tenant_id = p_tenant;
    perform app.ai_ledger(p_tenant, 'hold', units, 'held', null, new_id, null, null);
  end if;
  return jsonb_build_object('ok', true, 'usage_id', new_id, 'reserved_units', case when fund = 'customer' then units else 0 end,
    'funding', fund, 'available_units', greatest(available - case when fund = 'customer' then units else 0 end, 0));
end $$;

-- The provider has started answering: store its request id and input tokens, so a request
-- that dies after this point is charged for what Anthropic may have billed.
create function public.ai_mark_started(p_usage uuid, p_provider_request_id text, p_input_tokens integer,
  p_cache_read integer default 0, p_cache_5m integer default 0, p_cache_1h integer default 0)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_service_role() then raise exception 'not authorized' using errcode = '42501'; end if;
  update public.ai_usage set status = 'running', started_at = now(), provider_request_id = left(p_provider_request_id, 200),
    input_tokens = greatest(coalesce(p_input_tokens, 0), 0), cache_read_tokens = greatest(coalesce(p_cache_read, 0), 0),
    cache_write_5m_tokens = greatest(coalesce(p_cache_5m, 0), 0), cache_write_1h_tokens = greatest(coalesce(p_cache_1h, 0), 0)
  where id = p_usage and status = 'reserved';
end $$;

-- After the provider answers (or fails): charge the real cost, never more than the hold.
create function public.ai_settle(p_usage uuid, p_status text, p_model text, p_input integer, p_output integer,
  p_cache_read integer default 0, p_cache_5m integer default 0, p_cache_1h integer default 0,
  p_searches integer default 0, p_error text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_service_role() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_status not in ('succeeded', 'failed') then raise exception 'invalid status' using errcode = '22023'; end if;
  if least(p_input, p_output, p_cache_read, p_cache_5m, p_cache_1h, p_searches) < 0 then
    raise exception 'invalid token counts' using errcode = '22023';
  end if;
  return app.ai_close(p_usage, p_status, p_model, p_input, p_output, p_cache_read, p_cache_5m, p_cache_1h, p_searches, p_error);
end $$;

-- Nightly: stale holds everywhere, and expired credit lots. A lot only expires down to what
-- open holds still need, so a running request can always be paid for.
create function public.ai_maintenance() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; l record; w public.ai_wallets; spare bigint; n bigint; stale integer; expired bigint := 0;
begin
  if not app.is_service_role() then raise exception 'not authorized' using errcode = '42501'; end if;
  stale := app.ai_expire_stale(null);
  for r in select distinct tenant_id from public.ai_credit_lots where units_left > 0 and expires_at <= now() loop
    w := app.ai_lock_wallet(r.tenant_id);
    spare := greatest(w.allowance_units + app.ai_lots_left(r.tenant_id)
      + (select coalesce(sum(units_left), 0) from public.ai_credit_lots
         where tenant_id = r.tenant_id and units_left > 0 and expires_at <= now()) - w.held_units, 0);
    for l in select id, units_left from public.ai_credit_lots
             where tenant_id = w.tenant_id and units_left > 0 and expires_at <= now() order by expires_at for update loop
      n := least(l.units_left, spare);
      exit when n <= 0;
      update public.ai_credit_lots set units_left = units_left - n where id = l.id;
      spare := spare - n;
      expired := expired + n;
      perform app.ai_ledger(w.tenant_id, 'lot_expire', -n, 'lot', l.id, null, null, 'expired');
    end loop;
  end loop;
  return jsonb_build_object('stale_closed', stale, 'units_expired', expired);
end $$;

-- ---------------------------------------------------------------- allowance and credits
-- Starts a new allowance period. Unused allowance expires, except what open holds still
-- need. Idempotent by p_ref (a Stripe invoice id, or one generated for manual grants).
create function public.ai_start_period(p_tenant uuid, p_plan text, p_start timestamptz, p_end timestamptz,
  p_source text, p_ref text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w public.ai_wallets; pl public.plans; keep bigint; expire bigint;
begin
  if not (app.is_platform_admin() or app.is_service_role()) then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_source not in ('stripe', 'manual') or p_ref is null or length(p_ref) > 200 or p_end <= p_start then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  select * into pl from public.plans where key = p_plan;
  if not found then raise exception 'unknown plan' using errcode = '22023'; end if;
  if not exists (select 1 from public.tenants where id = p_tenant) then raise exception 'tenant not found' using errcode = 'P0002'; end if;
  w := app.ai_lock_wallet(p_tenant);
  if exists (select 1 from public.ai_credit_ledger where tenant_id = p_tenant and kind = 'allowance_grant' and ref = p_ref) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  keep := least(w.allowance_units, w.held_units);
  expire := w.allowance_units - keep;
  if expire > 0 then
    update public.ai_wallets set allowance_units = keep where tenant_id = p_tenant;
    perform app.ai_ledger(p_tenant, 'allowance_expire', -expire, 'allowance', null, null, null, 'period ended');
  end if;
  update public.ai_wallets set plan_key = pl.key, allowance_units = keep + pl.ai_monthly_units, period_granted_units = pl.ai_monthly_units,
    period_start = p_start, period_end = p_end, period_source = p_source, warned_levels = '{}', updated_at = now()
  where tenant_id = p_tenant;
  perform app.ai_ledger(p_tenant, 'allowance_grant', pl.ai_monthly_units, 'allowance', null, null, p_ref, pl.name || ' plan');
  if auth.uid() is not null then
    perform app.audit('ai.period_started', p_tenant, 'plan', pl.key,
      jsonb_build_object('source', p_source, 'units', pl.ai_monthly_units, 'start', p_start, 'end', p_end));
  end if;
  return jsonb_build_object('ok', true, 'duplicate', false, 'allowance_units', keep + pl.ai_monthly_units);
end $$;

-- Platform admin correction: positive adds a lot (12 months), negative removes unspent
-- credits (allowance first). Never below zero, never into credits that open holds need.
create function public.ai_admin_adjust(p_tenant uuid, p_units bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w public.ai_wallets; lot_id uuid; removable bigint; uncovered bigint;
begin
  if not app.is_platform_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_units = 0 or abs(p_units) > 100000000 or char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'invalid adjustment' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant) then raise exception 'tenant not found' using errcode = 'P0002'; end if;
  w := app.ai_lock_wallet(p_tenant);
  if p_units > 0 then
    insert into public.ai_credit_lots (tenant_id, source, units_granted, units_left, expires_at, note, created_by)
    values (p_tenant, 'adjustment', p_units, p_units, now() + interval '12 months', trim(p_reason), auth.uid())
    returning id into lot_id;
    perform app.ai_ledger(p_tenant, 'adjustment', p_units, 'lot', lot_id, null, null, trim(p_reason));
  else
    removable := greatest(w.allowance_units + app.ai_lots_left(p_tenant) - w.held_units, 0);
    if -p_units > removable then raise exception 'only % units can be removed', removable using errcode = '22023'; end if;
    uncovered := app.ai_take(p_tenant, -p_units, null, 'adjustment', trim(p_reason));
    if uncovered > 0 then raise exception 'adjustment failed' using errcode = '22023'; end if;
  end if;
  perform app.audit('ai.credits_adjusted', p_tenant, 'ai_wallet', p_tenant::text,
    jsonb_build_object('units', p_units, 'reason', trim(p_reason)));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- switches
-- The business's AI switch: owners and admins can turn AI off; only owners turn it back on.
create function public.ai_set_enabled(p_tenant uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_write(p_tenant, case when p_enabled then 'owner' else 'admin' end::public.member_role) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  insert into public.ai_settings (tenant_id) values (p_tenant) on conflict do nothing;
  update public.ai_settings set enabled = p_enabled,
    disabled_by = case when p_enabled then null else auth.uid() end,
    disabled_at = case when p_enabled then null else now() end,
    updated_at = now()
  where tenant_id = p_tenant;
  perform app.audit(case when p_enabled then 'ai.enabled' else 'ai.disabled' end, p_tenant, 'ai_settings', p_tenant::text, '{}'::jsonb);
end $$;

-- Nexora's switch, for one business (p_tenant) or for everyone (p_tenant null).
create function public.admin_set_ai_disabled(p_tenant uuid, p_disabled boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_tenant is null then
    update public.platform_flags set value = to_jsonb(not p_disabled), updated_by = auth.uid(), updated_at = now() where key = 'ai_enabled';
  else
    insert into public.ai_settings (tenant_id) values (p_tenant) on conflict do nothing;
    update public.ai_settings set platform_disabled = p_disabled,
      platform_disabled_reason = case when p_disabled then nullif(trim(p_reason), '') end, updated_at = now()
    where tenant_id = p_tenant;
  end if;
  perform app.audit(case when p_disabled then 'ai.platform_disabled' else 'ai.platform_enabled' end, p_tenant,
    'ai_settings', coalesce(p_tenant::text, 'all'), jsonb_build_object('reason', p_reason));
end $$;

-- ---------------------------------------------------------------- what members see
-- The business's AI balance in units. Members see their balance; owners and admins also see
-- the plan and period. Never includes provider cost.
create function public.ai_wallet_summary(p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare w public.ai_wallets; s public.ai_settings; lots bigint; next_expiry timestamptz; detail boolean;
begin
  if not app.can_read(p_tenant) then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into w from public.ai_wallets where tenant_id = p_tenant;
  select * into s from public.ai_settings where tenant_id = p_tenant;
  lots := app.ai_lots_left(p_tenant);
  select min(expires_at) into next_expiry from public.ai_credit_lots where tenant_id = p_tenant and units_left > 0 and expires_at > now();
  detail := app.is_platform_admin() or app.has_tenant_role(p_tenant, 'admin');
  return jsonb_build_object(
    'enabled', coalesce(s.enabled, true) and not coalesce(s.platform_disabled, false)
               and coalesce((select (value #>> '{}')::boolean from public.platform_flags where key = 'ai_enabled'), true),
    'switched_off_by_business', not coalesce(s.enabled, true),
    'available_units', greatest(coalesce(w.allowance_units, 0) + lots - coalesce(w.held_units, 0), 0),
    'allowance_units', case when detail then coalesce(w.allowance_units, 0) end,
    'period_granted_units', case when detail then coalesce(w.period_granted_units, 0) end,
    'lot_units', case when detail then lots end,
    'held_units', case when detail then coalesce(w.held_units, 0) end,
    'plan', case when detail then w.plan_key end,
    'period_end', case when detail then w.period_end end,
    'next_lot_expiry', case when detail then next_expiry end);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function app.ai_ledger_append_only(), app.ai_on_tenant_created(), app.ai_flag_numeric(text, numeric),
  app.ai_price(text, bigint, timestamptz),
  app.ai_cost_parts(public.ai_model_prices, bigint, bigint, bigint, bigint, bigint, bigint),
  app.ai_units_for_cost(bigint), app.ai_lots_left(uuid),
  app.ai_ledger(uuid, text, bigint, text, uuid, uuid, text, text), app.ai_lock_wallet(uuid),
  app.ai_take(uuid, bigint, uuid, text, text),
  app.ai_close(uuid, text, text, bigint, bigint, bigint, bigint, bigint, bigint, text),
  app.ai_expire_stale(uuid), app.is_service_role() from public;

revoke all on function
  public.ai_reserve(uuid, text, text, integer, integer, integer, text, text, text, text, integer, uuid),
  public.ai_mark_started(uuid, text, integer, integer, integer, integer),
  public.ai_settle(uuid, text, text, integer, integer, integer, integer, integer, integer, text),
  public.ai_maintenance(),
  public.ai_start_period(uuid, text, timestamptz, timestamptz, text, text),
  public.ai_admin_adjust(uuid, bigint, text),
  public.ai_set_enabled(uuid, boolean),
  public.admin_set_ai_disabled(uuid, boolean, text),
  public.ai_wallet_summary(uuid)
from public, anon;
grant execute on function
  public.ai_reserve(uuid, text, text, integer, integer, integer, text, text, text, text, integer, uuid),
  public.ai_start_period(uuid, text, timestamptz, timestamptz, text, text),
  public.ai_admin_adjust(uuid, bigint, text),
  public.ai_set_enabled(uuid, boolean),
  public.admin_set_ai_disabled(uuid, boolean, text),
  public.ai_wallet_summary(uuid)
to authenticated, service_role;
grant execute on function
  public.ai_mark_started(uuid, text, integer, integer, integer, integer),
  public.ai_settle(uuid, text, text, integer, integer, integer, integer, integer, integer, text),
  public.ai_maintenance()
to service_role;
