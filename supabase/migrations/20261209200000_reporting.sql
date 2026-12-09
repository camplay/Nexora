-- Phase 7 part 2: reporting.
--
--   site_page_views   first-party website traffic, no cookies: one row per site, day, page and
--                     source, with a view count. Filled by site_count_view(), which the public
--                     site calls through /api/site-view. No visitor is identified or stored.
--   report_traffic    views per day, top pages and top sources for a period (members).
--   report_trends     leads, bookings, won value and form submissions per day, plus form
--                     submissions by page and automation runs (owners and admins, like
--                     business_metrics, which the Analytics page also uses).

create table public.site_page_views (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  site_id uuid not null,
  day date not null,
  path text not null check (char_length(path) <= 300),
  -- utm_source, or the referring site's host when there's no utm_source; '' = direct.
  source text not null default '' check (char_length(source) <= 100),
  medium text not null default '' check (char_length(medium) <= 60),
  campaign text not null default '' check (char_length(campaign) <= 100),
  views integer not null default 0 check (views >= 0),
  primary key (site_id, day, path, source, medium, campaign),
  foreign key (site_id, tenant_id) references public.sites (id, tenant_id) on delete cascade
);
create index site_page_views_tenant_idx on public.site_page_views (tenant_id, day);

alter table public.site_page_views enable row level security;
alter table public.site_page_views force row level security;
revoke all on public.site_page_views from anon, authenticated;
grant select on public.site_page_views to authenticated;
create policy site_page_views_select on public.site_page_views for select to authenticated
  using ((select app.can_read(tenant_id)));

-- Counts one page view on a live site. Service role only (the /api/site-view endpoint).
create function public.site_count_view(p_site uuid, p_path text, p_source text, p_medium text, p_campaign text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.sites; v_tz text; v_day date;
begin
  select * into s from public.sites where id = p_site and status = 'live';
  if not found then return false; end if;
  if not exists (select 1 from public.tenants t where t.id = s.tenant_id and t.status = 'active') then return false; end if;
  select timezone into v_tz from public.tenants where id = s.tenant_id;
  v_day := (now() at time zone coalesce(v_tz, 'UTC'))::date;
  insert into public.site_page_views (tenant_id, site_id, day, path, source, medium, campaign, views)
  values (s.tenant_id, s.id, v_day,
          left(coalesce(p_path, ''), 300),
          lower(left(coalesce(p_source, ''), 100)),
          lower(left(coalesce(p_medium, ''), 60)),
          left(coalesce(p_campaign, ''), 100),
          1)
  on conflict (site_id, day, path, source, medium, campaign) do update set views = public.site_page_views.views + 1;
  return true;
end $$;

revoke all on function public.site_count_view(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.site_count_view(uuid, text, text, text, text) to service_role;

-- ---------------------------------------------------------------- traffic report
create function public.report_traffic(p_tenant uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not (app.is_platform_admin() or app.can_read(p_tenant)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  with v as (
    select * from public.site_page_views where tenant_id = p_tenant and day between p_from and p_to
  )
  select jsonb_build_object(
    'views', coalesce((select sum(views) from v), 0),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d::date, 'views', coalesce(x.n, 0)) order by d)
                        from generate_series(p_from, p_to, interval '1 day') d
                        left join (select day, sum(views) n from v group by day) x on x.day = d::date), '[]'::jsonb),
    'top_pages', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'views', n) order by n desc)
                           from (select path, sum(views) n from v group by path order by sum(views) desc limit 10) x), '[]'::jsonb),
    'top_sources', coalesce((select jsonb_agg(jsonb_build_object('source', source, 'medium', medium, 'views', n) order by n desc)
                             from (select source, medium, sum(views) n from v group by source, medium order by sum(views) desc limit 10) x), '[]'::jsonb),
    'top_campaigns', coalesce((select jsonb_agg(jsonb_build_object('campaign', campaign, 'views', n) order by n desc)
                               from (select campaign, sum(views) n from v where campaign <> '' group by campaign order by sum(views) desc limit 10) x), '[]'::jsonb)
  ) into result;
  return result;
end $$;

revoke all on function public.report_traffic(uuid, date, date) from public, anon;
grant execute on function public.report_traffic(uuid, date, date) to authenticated, service_role;

-- ---------------------------------------------------------------- trends report
create function public.report_trends(p_tenant uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb; v_tz text; t_from timestamptz; t_to timestamptz;
begin
  if not (app.is_platform_admin() or app.has_tenant_role(p_tenant, 'admin')) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  select coalesce(timezone, 'UTC') into v_tz from public.tenants where id = p_tenant;
  -- Whole days in the business's own time zone.
  t_from := p_from::timestamp at time zone v_tz;
  t_to := (p_to + 1)::timestamp at time zone v_tz;

  with
  days as (select d::date as day from generate_series(p_from, p_to, interval '1 day') d),
  l as (select (created_at at time zone v_tz)::date as day from public.leads where tenant_id = p_tenant and created_at >= t_from and created_at < t_to),
  a as (select (created_at at time zone v_tz)::date as day from public.appointments where tenant_id = p_tenant and created_at >= t_from and created_at < t_to),
  w as (select (l.closed_at at time zone v_tz)::date as day, l.value_cents from public.leads l join public.pipeline_stages s on s.id = l.stage_id
        where l.tenant_id = p_tenant and s.kind = 'won' and l.closed_at >= t_from and l.closed_at < t_to),
  f as (select (created_at at time zone v_tz)::date as day, page from public.form_submissions where tenant_id = p_tenant and created_at >= t_from and created_at < t_to),
  r as (select ar.status, au.name from public.automation_runs ar join public.automations au on au.id = ar.automation_id
        where ar.tenant_id = p_tenant and ar.created_at >= t_from and ar.created_at < t_to)
  select jsonb_build_object(
    'by_day', (select jsonb_agg(jsonb_build_object(
                  'day', d.day,
                  'leads', (select count(*) from l where l.day = d.day),
                  'booked', (select count(*) from a where a.day = d.day),
                  'won_cents', (select coalesce(sum(value_cents), 0) from w where w.day = d.day),
                  'forms', (select count(*) from f where f.day = d.day)) order by d.day) from days d),
    'forms_by_page', coalesce((select jsonb_agg(jsonb_build_object('page', page, 'count', n) order by n desc)
                               from (select coalesce(nullif(page, ''), '/') page, count(*) n from f group by 1 order by 2 desc limit 10) x), '[]'::jsonb),
    'pipeline', coalesce((select jsonb_agg(jsonb_build_object('stage', s.name, 'kind', s.kind, 'count', (
                              select count(*) from public.leads l2 where l2.stage_id = s.id)) order by s.position)
                          from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id
                          where s.tenant_id = p_tenant and p.is_default), '[]'::jsonb),
    'automations', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'runs', n, 'done', d, 'stopped', st) order by n desc)
                             from (select name, count(*) n, count(*) filter (where status = 'done') d,
                                          count(*) filter (where status in ('stopped', 'failed')) st
                                   from r group by name order by count(*) desc limit 10) x), '[]'::jsonb)
  ) into result;
  return result;
end $$;

revoke all on function public.report_trends(uuid, date, date) from public, anon;
grant execute on function public.report_trends(uuid, date, date) to authenticated, service_role;
