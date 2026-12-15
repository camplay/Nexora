-- Reporting tests: first-party page view counting, business isolation and the report
-- functions. Runs in one transaction and ROLLS BACK, so it is safe on any database with the
-- migrations applied.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/reporting.sql

begin;

create schema nx_rep;

create function nx_rep.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_rep.as_service() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  execute 'set local role service_role';
end $$;

create function nx_rep.expect_error(sql text, label text, pattern text default null) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    if pattern is not null and sqlerrm !~ pattern then
      raise exception 'FAIL: % (refused, but with "%" instead of %)', label, sqlerrm, pattern;
    end if;
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;

create function nx_rep.expect(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', label; end if;
end $$;

grant usage on schema nx_rep to authenticated, anon, service_role;
grant execute on all functions in schema nx_rep to authenticated, anon, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'staff-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';

select nx_rep.as_user('00000000-0000-0000-0000-00000000000a');
create temp table r_ids as
  select (public.admin_create_tenant('Acme Lawn', 'acme-lawn')).id as a,
         (public.admin_create_tenant('Bright Detail', 'bright-detail')).id as b;
grant select on r_ids to authenticated, service_role;
select public.create_invitation((select a from r_ids), 'owner-a@nexora.test', 'owner', repeat('a', 64));
select public.create_invitation((select a from r_ids), 'staff-a@nexora.test', 'staff', repeat('c', 64));
select public.create_invitation((select b from r_ids), 'owner-b@nexora.test', 'owner', repeat('b', 64));
select nx_rep.as_user('00000000-0000-0000-0000-0000000000a1'); select public.accept_invitation(repeat('a', 64));
select nx_rep.as_user('00000000-0000-0000-0000-0000000000a2'); select public.accept_invitation(repeat('c', 64));
select nx_rep.as_user('00000000-0000-0000-0000-0000000000b1'); select public.accept_invitation(repeat('b', 64));

select nx_rep.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.sites (tenant_id, name, slug) values ((select a from r_ids), 'Acme Lawn', 'acme-rep-live'), ((select a from r_ids), 'Draft', 'acme-rep-draft');
insert into public.pages (tenant_id, site_id, path, title) select (select a from r_ids), id, '', 'Home' from public.sites where slug = 'acme-rep-live';
select public.publish_site((select id from public.sites where slug = 'acme-rep-live'));
create temp table r_sites as select
  (select id from public.sites where slug = 'acme-rep-live') as live,
  (select id from public.sites where slug = 'acme-rep-draft') as draft;
grant select on r_sites to authenticated, anon, service_role;

-- Counting ---------------------------------------------------------------------------------
select nx_rep.expect_error(format($$select public.site_count_view(%L, '/', '', '', '')$$, (select live from r_sites)), 'Signed-in users cannot count views directly');
set local role anon;
select nx_rep.expect_error(format($$select public.site_count_view(%L, '/', '', '', '')$$, (select live from r_sites)), 'Visitors cannot count views directly');
select nx_rep.as_service();
do $$
begin
  if not public.site_count_view((select live from r_sites), '/', '', '', '') then raise exception 'FAIL: live view not counted'; end if;
  perform public.site_count_view((select live from r_sites), '/', '', '', '');
  perform public.site_count_view((select live from r_sites), '/services', 'Google', 'cpc', 'spring');
  perform public.site_count_view((select live from r_sites), '/services', 'google', 'cpc', 'spring');
  if public.site_count_view((select draft from r_sites), '/', '', '', '') then raise exception 'FAIL: draft site view counted'; end if;
  if public.site_count_view(gen_random_uuid(), '/', '', '', '') then raise exception 'FAIL: unknown site view counted'; end if;
end $$;
reset role;
select nx_rep.expect((select count(*) = 2 and sum(views) = 4 from public.site_page_views), 'Views are counted per page and source, sources in lower case');

-- Reading ----------------------------------------------------------------------------------
select nx_rep.as_user('00000000-0000-0000-0000-0000000000a2');
create temp table r_traffic as select public.report_traffic((select a from r_ids), current_date - 6, current_date + 1) as t;
select nx_rep.expect((select (t ->> 'views')::int = 4 from r_traffic), 'Staff see total views');
select nx_rep.expect((select jsonb_array_length(t -> 'by_day') = 8 from r_traffic), 'One entry per day, gaps filled');
select nx_rep.expect((select t #>> '{top_pages,0,path}' = '/' and (t #>> '{top_sources,0,views}')::int = 2 and t #>> '{top_campaigns,0,campaign}' = 'spring' from r_traffic),
  'Top pages, sources and campaigns');
select nx_rep.expect_error(format($$select public.report_trends(%L, current_date - 6, current_date)$$, (select a from r_ids)), 'Staff cannot see business trends', 'not authorized');
select nx_rep.expect_error(format($$select public.report_traffic(%L, current_date - 500, current_date)$$, (select a from r_ids)), 'Periods over 400 days are refused', 'invalid period');

select nx_rep.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_rep.expect((select count(*) = 0 from public.site_page_views), 'Business B cannot read A''s traffic rows');
select nx_rep.expect_error(format($$select public.report_traffic(%L, current_date - 6, current_date)$$, (select a from r_ids)), 'Business B cannot read A''s traffic report', 'not authorized');
select nx_rep.expect_error(format($$select public.report_trends(%L, current_date - 6, current_date)$$, (select a from r_ids)), 'Business B cannot read A''s trends', 'not authorized');

-- Trends -----------------------------------------------------------------------------------
select nx_rep.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.contacts (tenant_id, name, phone) values ((select a from r_ids), 'Pat Lee', '+12085550101');
insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title, value_cents)
  select (select a from r_ids), c.id, p.id, s.id, 'Spring cleanup', 25000
  from public.contacts c, public.pipelines p join public.pipeline_stages s on s.pipeline_id = p.id
  where c.name = 'Pat Lee' and p.tenant_id = (select a from r_ids) and p.is_default and s.kind = 'won';
create temp table r_trends as select public.report_trends((select a from r_ids), current_date - 6, current_date + 1) as t;
select nx_rep.expect((select (select sum((d ->> 'leads')::int) from jsonb_array_elements(t -> 'by_day') d) = 1 from r_trends), 'Trends count new leads');
select nx_rep.expect((select (select sum((d ->> 'won_cents')::int) from jsonb_array_elements(t -> 'by_day') d) = 25000 from r_trends), 'Trends count won value');
select nx_rep.expect((select exists (select 1 from jsonb_array_elements(t -> 'pipeline') s where s ->> 'kind' = 'won' and (s ->> 'count')::int = 1) from r_trends), 'Pipeline snapshot by stage');

reset role;
-- A flood of made-up paths stops adding rows at 2,000 per site and day; known rows keep counting.
insert into public.site_page_views (tenant_id, site_id, day, path, source, medium, campaign, views)
select s.tenant_id, s.id, v.day, '/junk-' || g, '', '', '', 1
from public.sites s, (select day from public.site_page_views limit 1) v, generate_series(1, 1998) g
where s.id = (select live from r_sites);
select nx_rep.as_service();
do $$
begin
  if public.site_count_view((select live from r_sites), '/brand-new', '', '', '') then raise exception 'FAIL: new row added past the cap'; end if;
  if not public.site_count_view((select live from r_sites), '/', '', '', '') then raise exception 'FAIL: known page stopped counting'; end if;
end $$;
reset role;
select nx_rep.expect((select count(*) = 2000 from public.site_page_views), 'Page view rows are capped per site and day');

select 'ALL REPORTING CHECKS PASSED' as result;
rollback;
