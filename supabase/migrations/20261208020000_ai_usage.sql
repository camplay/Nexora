-- AI step 1: a record of every AI request per business, for monthly limits and costs.
-- Rows are written only through record_ai_usage() (by owners/admins of an active business,
-- or platform admins), so members can't hide usage; members can read their own business's rows.

create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  feature text not null check (feature in ('site_generate', 'field_rewrite', 'seo_suggest', 'alt_text')),
  model text not null check (length(model) <= 60),
  input_tokens integer not null check (input_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  -- Millionths of a US dollar, so tiny requests don't round to zero.
  cost_micro_usd bigint not null check (cost_micro_usd >= 0),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object' and length(metadata::text) <= 2000),
  created_at timestamptz not null default now()
);
create index ai_usage_tenant_created_idx on public.ai_usage (tenant_id, created_at desc);
create index ai_usage_user_idx on public.ai_usage (user_id);

alter table public.ai_usage enable row level security;
alter table public.ai_usage force row level security;

grant select on public.ai_usage to authenticated;
create policy ai_usage_select on public.ai_usage for select to authenticated
  using (app.can_read(tenant_id));

create function public.record_ai_usage(
  p_tenant uuid, p_feature text, p_model text, p_input integer, p_output integer, p_cost bigint, p_metadata jsonb default '{}'::jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_write(p_tenant, 'admin') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.ai_usage (tenant_id, user_id, feature, model, input_tokens, output_tokens, cost_micro_usd, metadata)
  values (p_tenant, auth.uid(), p_feature, p_model, p_input, p_output, p_cost, coalesce(p_metadata, '{}'::jsonb));
end $$;
revoke all on function public.record_ai_usage(uuid, text, text, integer, integer, bigint, jsonb) from public, anon;
grant execute on function public.record_ai_usage(uuid, text, text, integer, integer, bigint, jsonb) to authenticated, service_role;

-- What a business has spent on AI since the start of the current month (UTC), in micro-dollars.
create function public.ai_spend_this_month(p_tenant uuid) returns bigint
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(cost_micro_usd), 0)::bigint from public.ai_usage
  where tenant_id = p_tenant and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
$$;
revoke all on function public.ai_spend_this_month(uuid) from public, anon;
grant execute on function public.ai_spend_this_month(uuid) to authenticated, service_role;
