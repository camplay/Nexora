-- AI phase F, part 1: business insights, written reports and a daily plan.
--
--   insights   short insight cards with suggested next steps (owner/admin; can run weekly
--              on its own once an owner or admin switches that on)
--   report     a written report for a chosen period (owner/admin)
--   ops_plan   "plan my day" from today's appointments and open tasks (staff)
--
-- AI only ever sees aggregates computed here, never customer lists (decision in the plan).
-- The numbers themselves are free: the Insights page shows them without using credits.

insert into public.ai_features (key, label, min_role, background_allowed, daily_limit) values
  ('insights', 'Business insights', 'admin', true, 50),
  ('report', 'Business report', 'admin', false, 50),
  ('ops_plan', 'Plan my day', 'staff', false, 300);

-- ---------------------------------------------------------------- metrics
-- Counts only, for one business and period. Owners, admins, platform admins and the
-- service role (weekly run) may call it.
create function public.business_metrics(p_tenant uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not (app.is_service_role() or app.is_platform_admin() or app.has_tenant_role(p_tenant, 'admin')) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then
    raise exception 'invalid period' using errcode = '22023';
  end if;

  with
  new_leads as (
    select l.id, l.contact_id, l.source, l.service, l.created_at from public.leads l
    where l.tenant_id = p_tenant and l.created_at >= p_from and l.created_at < p_to
  ),
  closed as (
    select s.kind, l.value_cents from public.leads l join public.pipeline_stages s on s.id = l.stage_id
    where l.tenant_id = p_tenant and l.closed_at >= p_from and l.closed_at < p_to and s.kind in ('won', 'lost')
  ),
  -- First human or AI-sent contact after each new lead: an outbound text (not an automatic
  -- confirmation or reminder) or a logged call, email, text or note by a team member.
  first_touch as (
    select nl.id, nl.created_at,
      least(
        (select min(m.created_at) from public.messages m join public.conversations c on c.id = m.conversation_id
          where c.tenant_id = p_tenant and c.contact_id = nl.contact_id and m.direction = 'outbound'
            and m.kind in ('manual', 'auto_reply', 'automation') and m.created_at >= nl.created_at),
        (select min(a.created_at) from public.activities a
          where a.tenant_id = p_tenant and a.contact_id = nl.contact_id and a.actor_id is not null
            and a.type in ('call', 'email', 'sms', 'note') and a.created_at >= nl.created_at)
      ) as touched_at
    from new_leads nl
  ),
  appts_booked as (
    select a.source from public.appointments a
    where a.tenant_id = p_tenant and a.created_at >= p_from and a.created_at < p_to
  ),
  appts_held as (
    select a.status from public.appointments a
    where a.tenant_id = p_tenant and a.starts_at >= p_from and a.starts_at < p_to
  ),
  msgs as (
    select m.direction, m.kind from public.messages m
    where m.tenant_id = p_tenant and m.created_at >= p_from and m.created_at < p_to
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'new_contacts', (select count(*) from public.contacts where tenant_id = p_tenant and created_at >= p_from and created_at < p_to),
    'leads', jsonb_build_object(
      'new', (select count(*) from new_leads),
      'by_source', coalesce((select jsonb_object_agg(source, n) from (select source, count(*) n from new_leads group by source) x), '{}'::jsonb),
      'top_services', coalesce((select jsonb_agg(jsonb_build_object('service', service, 'count', n) order by n desc) from (
          select service, count(*) n from new_leads where service is not null group by service order by count(*) desc limit 5) x), '[]'::jsonb),
      'won', (select count(*) from closed where kind = 'won'),
      'won_value_cents', (select coalesce(sum(value_cents), 0) from closed where kind = 'won'),
      'lost', (select count(*) from closed where kind = 'lost'),
      'open_now', (select count(*) from public.leads l join public.pipeline_stages s on s.id = l.stage_id
                   where l.tenant_id = p_tenant and s.kind = 'open'),
      'open_untouched_7d', (select count(*) from public.leads l join public.pipeline_stages s on s.id = l.stage_id
                   where l.tenant_id = p_tenant and s.kind = 'open' and l.updated_at < now() - interval '7 days')),
    'response', jsonb_build_object(
      'reached', (select count(*) from first_touch where touched_at is not null),
      'not_reached', (select count(*) from first_touch where touched_at is null),
      'within_1h', (select count(*) from first_touch where touched_at < created_at + interval '1 hour'),
      'median_minutes', (select round((percentile_cont(0.5) within group (order by extract(epoch from touched_at - created_at)) / 60)::numeric)
                         from first_touch where touched_at is not null)),
    'appointments', jsonb_build_object(
      'booked', (select count(*) from appts_booked),
      'booked_online', (select count(*) from appts_booked where source = 'website'),
      'held', (select count(*) from appts_held where status = 'completed'),
      'scheduled', (select count(*) from appts_held where status = 'scheduled'),
      'cancelled', (select count(*) from appts_held where status = 'cancelled'),
      'no_show', (select count(*) from appts_held where status = 'no_show')),
    'texts', jsonb_build_object(
      'received', (select count(*) from msgs where direction = 'inbound'),
      'sent', (select count(*) from msgs where direction = 'outbound'),
      'sent_automatically', (select count(*) from msgs where direction = 'outbound' and kind in ('confirmation', 'reminder', 'change', 'auto_reply', 'automation'))),
    'tasks', jsonb_build_object(
      'created', (select count(*) from public.tasks where tenant_id = p_tenant and created_at >= p_from and created_at < p_to),
      'done', (select count(*) from public.tasks where tenant_id = p_tenant and done_at >= p_from and done_at < p_to),
      'overdue_now', (select count(*) from public.tasks where tenant_id = p_tenant and done_at is null and due_at < now()))
  ) into result;
  return result;
end $$;

revoke all on function public.business_metrics(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.business_metrics(uuid, timestamptz, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------- saved insights and reports
create table public.ai_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  kind text not null check (kind in ('insights', 'report')),
  period_from timestamptz not null,
  period_to timestamptz not null check (period_to > period_from),
  title text not null check (char_length(title) between 1 and 160),
  -- The AI's output as returned (validated by the app before saving).
  body jsonb not null check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 60000),
  -- The numbers it was written from, so the report still makes sense later.
  metrics jsonb not null check (jsonb_typeof(metrics) = 'object' and pg_column_size(metrics) <= 30000),
  usage_id uuid references public.ai_usage (id) on delete set null,
  trigger text not null check (trigger in ('user', 'weekly')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index ai_reports_tenant_idx on public.ai_reports (tenant_id, created_at desc);
create index ai_reports_usage_idx on public.ai_reports (usage_id);
create index ai_reports_created_by_idx on public.ai_reports (created_by);
create unique index ai_reports_weekly_idx on public.ai_reports (tenant_id, period_from) where trigger = 'weekly';

alter table public.ai_reports enable row level security;
alter table public.ai_reports force row level security;
revoke all on public.ai_reports from anon, authenticated;
grant select, delete on public.ai_reports to authenticated;
create policy ai_reports_select on public.ai_reports for select to authenticated
  using ((select app.is_platform_admin()) or (select app.has_tenant_role(tenant_id, 'admin')));
create policy ai_reports_delete on public.ai_reports for delete to authenticated
  using ((select app.can_write(tenant_id, 'admin')));

-- Saves a report after the AI request that wrote it has succeeded and been paid for.
create function public.ai_save_report(p_tenant uuid, p_kind text, p_from timestamptz, p_to timestamptz,
  p_title text, p_body jsonb, p_metrics jsonb, p_usage uuid, p_trigger text default 'user') returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid; me uuid := auth.uid();
begin
  if p_trigger = 'weekly' then
    if not app.is_service_role() then raise exception 'not authorized' using errcode = '42501'; end if;
    me := null;
  elsif p_trigger = 'user' then
    if not app.can_write(p_tenant, 'admin') then raise exception 'not authorized' using errcode = '42501'; end if;
  else
    raise exception 'invalid trigger' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ai_usage where id = p_usage and tenant_id = p_tenant and status = 'succeeded'
                 and feature in ('insights', 'report')) then
    raise exception 'AI request not found' using errcode = '22023';
  end if;
  if exists (select 1 from public.ai_reports where usage_id = p_usage) then
    raise exception 'already saved' using errcode = '23505';
  end if;
  insert into public.ai_reports (tenant_id, kind, period_from, period_to, title, body, metrics, usage_id, trigger, created_by)
  values (p_tenant, p_kind, p_from, p_to, left(trim(p_title), 160), p_body, p_metrics, p_usage, p_trigger, me)
  on conflict (tenant_id, period_from) where trigger = 'weekly' do nothing
  returning id into new_id;
  return new_id;
end $$;

revoke all on function public.ai_save_report(uuid, text, timestamptz, timestamptz, text, jsonb, jsonb, uuid, text) from public, anon;
grant execute on function public.ai_save_report(uuid, text, timestamptz, timestamptz, text, jsonb, jsonb, uuid, text) to authenticated, service_role;

-- Businesses with weekly insights switched on, for the nightly job (runs Mondays).
create function public.ai_weekly_insight_tenants() returns table (tenant_id uuid, timezone text)
language sql stable security definer set search_path = '' as $$
  select s.tenant_id, coalesce(t.timezone, 'America/Boise')
  from public.ai_settings s join public.tenants t on t.id = s.tenant_id
  where app.is_service_role() and s.enabled and not s.platform_disabled and t.status = 'active'
    and coalesce((s.background ->> 'insights')::boolean, false)
$$;
revoke all on function public.ai_weekly_insight_tenants() from public, anon, authenticated;
grant execute on function public.ai_weekly_insight_tenants() to service_role;
