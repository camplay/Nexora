-- AI phase E: Nexora's own AI economics, for platform admins only.
--
-- One report function that requires a platform admin (who must be at aal2 once they have a
-- second step set up, see app.is_platform_admin). No business role, owner included, can
-- call it. Provider dollars never leave these admin-only functions and tables.
--
-- Until Stripe billing exists there is no AI revenue to report, so "value" is the credits
-- businesses used, at the credit price (1 credit = $0.01): what they would have paid for
-- it. Margin = that value minus provider cost.
--
-- ai_cost_reconciliations: each day, Nexora's recorded provider cost next to what
-- Anthropic's cost report says (filled in by the nightly job when an Admin API key exists).

create table public.ai_cost_reconciliations (
  day date primary key,
  reported_micro_usd bigint not null check (reported_micro_usd >= 0),
  recorded_micro_usd bigint not null check (recorded_micro_usd >= 0),
  difference_micro_usd bigint generated always as (reported_micro_usd - recorded_micro_usd) stored,
  checked_at timestamptz not null default now()
);

alter table public.ai_cost_reconciliations enable row level security;
alter table public.ai_cost_reconciliations force row level security;
revoke all on public.ai_cost_reconciliations from anon, authenticated;
grant select on public.ai_cost_reconciliations to authenticated;
create policy ai_cost_reconciliations_select on public.ai_cost_reconciliations for select to authenticated
  using ((select app.is_platform_admin()));

-- Records one day's Anthropic-reported cost next to what Nexora recorded (UTC days).
create function public.ai_record_reconciliation(p_day date, p_reported_micro_usd bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare recorded bigint;
begin
  if not app.is_service_role() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_reported_micro_usd is null or p_reported_micro_usd < 0 then raise exception 'invalid amount' using errcode = '22023'; end if;
  select coalesce(sum(cost_micro_usd), 0) into recorded from public.ai_provider_costs
  where created_at >= p_day::timestamp at time zone 'UTC' and created_at < (p_day + 1)::timestamp at time zone 'UTC';
  insert into public.ai_cost_reconciliations (day, reported_micro_usd, recorded_micro_usd, checked_at)
  values (p_day, p_reported_micro_usd, recorded, now())
  on conflict (day) do update set reported_micro_usd = excluded.reported_micro_usd,
    recorded_micro_usd = excluded.recorded_micro_usd, checked_at = now();
  return jsonb_build_object('day', p_day, 'reported', p_reported_micro_usd, 'recorded', recorded);
end $$;

-- The whole economics report for a period. Amounts are micro-dollars (provider cost) and
-- units (credits x 1,000).
create function public.admin_ai_economics(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not app.is_platform_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then
    raise exception 'invalid period' using errcode = '22023';
  end if;

  with u as (
    select u.id, u.tenant_id, u.feature, u.model, u.status, u.funding, u.reject_reason, u.error_code, u.created_at,
      u.input_tokens, u.output_tokens, u.cache_read_tokens, u.cache_write_5m_tokens, u.cache_write_1h_tokens,
      u.credit_units, u.uncovered_units, coalesce(c.cost_micro_usd, 0) as cost
    from public.ai_usage u left join public.ai_provider_costs c on c.usage_id = u.id
    where u.created_at >= p_from and u.created_at < p_to
  )
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'requests', count(*),
        'succeeded', count(*) filter (where status = 'succeeded'),
        'failed', count(*) filter (where status in ('failed', 'abandoned')),
        'rejected', count(*) filter (where status = 'rejected'),
        'customer_cost', coalesce(sum(cost) filter (where funding = 'customer'), 0),
        'internal_cost', coalesce(sum(cost) filter (where funding <> 'customer'), 0),
        'credit_units', coalesce(sum(credit_units), 0),
        'uncovered_units', coalesce(sum(uncovered_units), 0),
        'settled_at_cap', count(*) filter (where uncovered_units > 0),
        'failure_cost', coalesce(sum(cost) filter (where status in ('failed', 'abandoned')), 0)) from u),
    'granted_units', (select jsonb_build_object(
        'allowance', coalesce(sum(units) filter (where kind = 'allowance_grant'), 0),
        'lots', coalesce(sum(units) filter (where kind = 'lot_grant'), 0),
        'adjustments', coalesce(sum(units) filter (where kind = 'adjustment'), 0))
      from public.ai_credit_ledger where created_at >= p_from and created_at < p_to),
    'daily', coalesce((select jsonb_agg(d order by d ->> 'day') from (
        select jsonb_build_object('day', to_char(date_trunc('day', created_at at time zone 'UTC'), 'YYYY-MM-DD'),
          'requests', count(*), 'cost', coalesce(sum(cost), 0), 'credit_units', coalesce(sum(credit_units), 0)) d
        from u group by date_trunc('day', created_at at time zone 'UTC')) x), '[]'::jsonb),
    'by_tenant', coalesce((select jsonb_agg(t order by (t ->> 'cost')::bigint desc) from (
        select jsonb_build_object('tenant_id', u.tenant_id, 'name', tn.name, 'slug', tn.slug,
          'requests', count(*), 'cost', coalesce(sum(u.cost), 0), 'internal_cost', coalesce(sum(u.cost) filter (where u.funding <> 'customer'), 0),
          'credit_units', coalesce(sum(u.credit_units), 0), 'plan', w.plan_key,
          'allowance_used_pct', case when w.period_granted_units > 0
            then round(100.0 * (w.period_granted_units - w.allowance_units) / w.period_granted_units) end) t
        from u join public.tenants tn on tn.id = u.tenant_id left join public.ai_wallets w on w.tenant_id = u.tenant_id
        group by u.tenant_id, tn.name, tn.slug, w.plan_key, w.period_granted_units, w.allowance_units) x), '[]'::jsonb),
    'by_feature', coalesce((select jsonb_agg(f order by (f ->> 'cost')::bigint desc) from (
        select jsonb_build_object('feature', feature, 'requests', count(*), 'cost', coalesce(sum(cost), 0),
          'avg_cost', coalesce(round(avg(cost) filter (where status <> 'rejected')), 0),
          'credit_units', coalesce(sum(credit_units), 0),
          'avg_credit_units', coalesce(round(avg(credit_units) filter (where status <> 'rejected')), 0)) f
        from u group by feature) x), '[]'::jsonb),
    'top_requests', coalesce((select jsonb_agg(r order by (r ->> 'cost')::bigint desc) from (
        select jsonb_build_object('id', u.id, 'created_at', u.created_at, 'tenant', tn.name, 'feature', u.feature, 'model', u.model,
          'status', u.status, 'input', u.input_tokens, 'output', u.output_tokens, 'cache_read', u.cache_read_tokens,
          'cache_write', u.cache_write_5m_tokens + u.cache_write_1h_tokens, 'cost', u.cost, 'credit_units', u.credit_units) r
        from u join public.tenants tn on tn.id = u.tenant_id where u.cost > 0 order by u.cost desc limit 50) x), '[]'::jsonb),
    'reasons', coalesce((select jsonb_agg(r order by (r ->> 'count')::bigint desc) from (
        select jsonb_build_object('reason', coalesce(reject_reason, error_code, status), 'status', status, 'count', count(*), 'cost', coalesce(sum(cost), 0)) r
        from u where status in ('rejected', 'failed', 'abandoned') group by coalesce(reject_reason, error_code, status), status) x), '[]'::jsonb),
    'near_limit', coalesce((select jsonb_agg(n order by (n ->> 'used_pct')::numeric desc) from (
        select jsonb_build_object('tenant_id', w.tenant_id, 'name', tn.name, 'plan', w.plan_key,
          'used_pct', round(100.0 * (w.period_granted_units - w.allowance_units) / w.period_granted_units),
          'days_left', greatest(0, ceil(extract(epoch from (w.period_end - now())) / 86400))) n
        from public.ai_wallets w join public.tenants tn on tn.id = w.tenant_id
        where w.period_granted_units > 0 and w.period_end > now()
          and (w.period_granted_units - w.allowance_units) >= 0.8 * w.period_granted_units) x), '[]'::jsonb),
    'reconciliation', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'reported', reported_micro_usd,
          'recorded', recorded_micro_usd, 'difference', difference_micro_usd) order by day desc)
        from public.ai_cost_reconciliations where day >= (p_from at time zone 'UTC')::date and day < (p_to at time zone 'UTC')::date + 1), '[]'::jsonb)
  ) into result;
  return result;
end $$;

revoke all on function public.ai_record_reconciliation(date, bigint), public.admin_ai_economics(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_ai_economics(timestamptz, timestamptz) to authenticated;
grant execute on function public.ai_record_reconciliation(date, bigint) to service_role;
