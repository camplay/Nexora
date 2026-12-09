-- Marketing M0 tests: channel rules, campaigns and links, spend permissions, website touches,
-- campaign matching, the report (models, window, proration) and the token store's lockdown.
-- Runs in one transaction and ROLLS BACK, so it is safe on any database with the migrations.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/marketing.sql

begin;

create schema nx_mkt;

create function nx_mkt.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_mkt.as_service() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  execute 'set local role service_role';
end $$;

create function nx_mkt.expect_error(sql text, label text, pattern text default null) returns void language plpgsql as $$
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

create function nx_mkt.expect(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', label; end if;
end $$;

grant usage on schema nx_mkt to authenticated, anon, service_role;
grant execute on all functions in schema nx_mkt to authenticated, anon, service_role;

-- Channel rules ---------------------------------------------------------------------------
select nx_mkt.expect(app.marketing_channel('cpc', 'google', null, '{}') = 'paid_search', 'cpc from Google is paid search');
select nx_mkt.expect(app.marketing_channel('cpc', 'facebook', null, '{}') = 'paid_social', 'cpc from Facebook is paid social');
select nx_mkt.expect(app.marketing_channel('Email', null, null, '{}') = 'email', 'Medium matching ignores case');
select nx_mkt.expect(app.marketing_channel('sms', null, null, '{}') = 'sms', 'sms medium');
select nx_mkt.expect(app.marketing_channel('flyer', null, null, '{}') = 'offline', 'flyer is offline');
select nx_mkt.expect(app.marketing_channel('weird', null, null, '{}') = 'other', 'Unknown medium is other');
select nx_mkt.expect(app.marketing_channel(null, null, null, '{"gclid":"x"}') = 'paid_search', 'A gclid alone is paid search');
select nx_mkt.expect(app.marketing_channel(null, null, null, '{"fbclid":"x"}') = 'social', 'An fbclid alone is social');
select nx_mkt.expect(app.marketing_channel(null, null, 'www.google.com', '{}') = 'organic_search', 'Google referrer is organic search');
select nx_mkt.expect(app.marketing_channel(null, null, 'l.facebook.com', '{}') = 'social', 'Facebook referrer is social');
select nx_mkt.expect(app.marketing_channel(null, null, 'nextdoor.com', '{}') = 'social', 'Nextdoor referrer is social');
select nx_mkt.expect(app.marketing_channel(null, null, 'blog.example.com', '{}') = 'referral', 'Other sites are referrals');
select nx_mkt.expect(app.marketing_channel(null, null, null, '{}') = 'direct', 'Nothing at all is direct');

-- Fixtures: business A (owner, staff, viewer), business B (owner) ------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'staff-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'viewer-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';

select nx_mkt.as_user('00000000-0000-0000-0000-00000000000a');
create temp table x_ids as
  select (public.admin_create_tenant('Acme Lawn', 'acme-lawn')).id as a,
         (public.admin_create_tenant('Bright Detail', 'bright-detail')).id as b;
grant select on x_ids to authenticated, service_role;
select public.create_invitation((select a from x_ids), 'owner-a@nexora.test', 'owner', repeat('a', 64));
select public.create_invitation((select a from x_ids), 'staff-a@nexora.test', 'staff', repeat('c', 64));
select public.create_invitation((select a from x_ids), 'viewer-a@nexora.test', 'viewer', repeat('d', 64));
select public.create_invitation((select b from x_ids), 'owner-b@nexora.test', 'owner', repeat('b', 64));
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a1'); select public.accept_invitation(repeat('a', 64));
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a2'); select public.accept_invitation(repeat('c', 64));
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a3'); select public.accept_invitation(repeat('d', 64));
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000b1'); select public.accept_invitation(repeat('b', 64));

reset role;
insert into public.sites (tenant_id, name, slug) values ((select a from x_ids), 'Acme Lawn', 'acme-mkt-site');
insert into public.sites (tenant_id, name, slug) values ((select b from x_ids), 'Bright', 'bright-mkt-site');
insert into public.contacts (tenant_id, name, phone) values ((select a from x_ids), 'Pat Lee', '+12085550101');
insert into public.contacts (tenant_id, name, phone) values ((select a from x_ids), 'Sam Ray', '+12085550102');
insert into public.contacts (tenant_id, name, phone) values ((select b from x_ids), 'Bo Bee', '+12085550201');
create temp table x_f as select
  (select id from public.sites where slug = 'acme-mkt-site') as site_a,
  (select id from public.sites where slug = 'bright-mkt-site') as site_b,
  (select id from public.contacts where name = 'Pat Lee') as pat,
  (select id from public.contacts where name = 'Sam Ray') as sam,
  (select id from public.contacts where name = 'Bo Bee') as bo,
  (select id from public.pipelines where tenant_id = (select a from x_ids) and is_default) as pipeline,
  (select id from public.pipeline_stages where tenant_id = (select a from x_ids) and name = 'New lead') as new_stage,
  (select id from public.pipeline_stages where tenant_id = (select a from x_ids) and name = 'Won') as won_stage;
grant select on x_f to authenticated, service_role;

insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title, value_cents, source, created_at) values
  ((select a from x_ids), (select pat from x_f), (select pipeline from x_f), (select won_stage from x_f), 'Pat mowing', 50000, 'website', now() - interval '2 days'),
  ((select a from x_ids), (select sam from x_f), (select pipeline from x_f), (select new_stage from x_f), 'Sam cleanup', 20000, 'phone', now() - interval '1 day');
create temp table x_l as select
  (select id from public.leads where title = 'Pat mowing') as pat_lead,
  (select id from public.leads where title = 'Sam cleanup') as sam_lead;
grant select on x_l to authenticated, service_role;

-- Campaigns and links ---------------------------------------------------------------------
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a2');
insert into public.marketing_campaigns (tenant_id, name, slug, channel, status, budget_cents)
  values ((select a from x_ids), 'Spring cleanup', 'spring-cleanup', 'paid_social', 'active', 30000);
select nx_mkt.expect((select created_by = '00000000-0000-0000-0000-0000000000a2' from public.marketing_campaigns where slug = 'spring-cleanup'),
  'Staff can create a campaign and it records who made it');
select nx_mkt.expect_error(format($$insert into public.marketing_campaigns (tenant_id, name, slug) values (%L, 'Bad', 'Has Spaces')$$, (select a from x_ids)),
  'Campaign slugs must be url-safe', 'slug_check');
select nx_mkt.expect_error(format($$insert into public.marketing_campaigns (tenant_id, name, slug) values (%L, 'Dup', 'spring-cleanup')$$, (select a from x_ids)),
  'Campaign slugs are unique per business', 'unique');
insert into public.campaign_links (campaign_id, label, destination, utm_source, utm_medium)
  values ((select id from public.marketing_campaigns where slug = 'spring-cleanup'), 'Facebook ad', 'https://acme.test/', 'facebook', 'cpc');
select nx_mkt.expect((select tenant_id = (select a from x_ids) from public.campaign_links where label = 'Facebook ad'),
  'A link takes its campaign''s business');
delete from public.marketing_campaigns where slug = 'spring-cleanup';
select nx_mkt.expect((select count(*) = 1 from public.marketing_campaigns where slug = 'spring-cleanup'), 'Staff cannot delete campaigns');
reset role;
create temp table x_c as select id from public.marketing_campaigns where slug = 'spring-cleanup';
grant select on x_c to authenticated, service_role;

select nx_mkt.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_mkt.expect((select count(*) = 0 from public.marketing_campaigns), 'Another business sees no campaigns');
select nx_mkt.expect((select count(*) = 0 from public.campaign_links), 'Another business sees no links');
select nx_mkt.expect_error(format($$insert into public.campaign_links (campaign_id, label, destination, utm_source, utm_medium) values (%L, 'x', 'https://x.test/', 'a', 'b')$$,
  (select id from x_c)), 'Another business cannot add links to a campaign', 'row-level security');

-- Spend: owners and admins only -----------------------------------------------------------
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_mkt.expect_error(format($$insert into public.marketing_spend (tenant_id, channel, month, amount_cents) values (%L, 'paid_social', date_trunc('month', now())::date, 100)$$, (select a from x_ids)),
  'Staff cannot enter spend', 'row-level security');
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.marketing_spend (tenant_id, campaign_id, channel, month, amount_cents)
  values ((select a from x_ids), (select id from public.marketing_campaigns where slug = 'spring-cleanup'), 'paid_social',
          date_trunc('month', now())::date, 31000);
select nx_mkt.expect_error(format($$insert into public.marketing_spend (tenant_id, channel, month, amount_cents) values (%L, 'paid_social', '2026-12-15', 100)$$, (select a from x_ids)),
  'Spend months start on the 1st', 'month_check');
reset role;
select nx_mkt.expect((select count(*) = 1 from public.audit_log where action = 'marketing.spend_added' and tenant_id = (select a from x_ids)),
  'Entering spend is audited');
select nx_mkt.expect((select count(*) = 1 from public.audit_log where action = 'campaign.created' and tenant_id = (select a from x_ids)),
  'Creating a campaign is audited');

-- Website touches ------------------------------------------------------------------------
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a1');
select nx_mkt.expect_error(format($$select public.marketing_record_touch(%L, 'form', %L, null, null, '{}')$$, (select site_a from x_f), (select pat from x_f)),
  'Signed-in users cannot call the website touch function');
select nx_mkt.expect_error(format($$insert into public.marketing_touches (tenant_id, contact_id, kind, channel) values (%L, %L, 'form', 'direct')$$, (select a from x_ids), (select pat from x_f)),
  'Users cannot fake website touches', 'row-level security');

select nx_mkt.as_service();
select nx_mkt.expect(public.marketing_record_touch((select site_a from x_f), 'form', (select pat from x_f), (select pat_lead from x_l),
  null, jsonb_build_object('utm_source', 'facebook', 'utm_medium', 'cpc', 'utm_campaign', 'Spring-Cleanup',
    'fbclid', 'abc_123', 'landing_page', '/spring', 'referrer_host', 'l.facebook.com', 'landed_at', (now() - interval '3 days')::text)) is not null,
  'The website records a touch');
select nx_mkt.expect((select campaign_id = (select id from public.marketing_campaigns where slug = 'spring-cleanup')
                        and channel = 'paid_social' and click_ids = '{"fbclid":"abc_123"}'::jsonb and landing_page = '/spring'
                      from public.marketing_touches where lead_id = (select pat_lead from x_l) and kind = 'form'),
  'The touch is matched to its campaign (ignoring case) with channel and click id');
select nx_mkt.expect(public.marketing_record_touch((select site_b from x_f), 'form', (select pat from x_f), null, null, '{}') is null,
  'A site cannot attach a touch to another business''s contact');
select nx_mkt.expect(public.marketing_record_touch((select site_a from x_f), 'form', (select sam from x_f), (select pat_lead from x_l),
  null, jsonb_build_object('landed_at', '1999-01-01', 'gclid', 'bad id with spaces', 'landing_page', 'javascript:x')) is not null,
  'Odd values are cleaned, not refused');
select nx_mkt.expect((select occurred_at > now() - interval '91 days' and click_ids = '{}'::jsonb and landing_page is null and channel = 'direct'
                      from public.marketing_touches where contact_id = (select sam from x_f)),
  'Old landing times are clamped and bad click ids and pages dropped');
delete from public.marketing_touches where contact_id = (select sam from x_f);

-- A campaign created later picks up touches that already carried its name.
select public.marketing_record_touch((select site_a from x_f), 'form', (select pat from x_f), null, null,
  jsonb_build_object('utm_campaign', 'fall-promo', 'utm_medium', 'email'));
reset role;
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.marketing_campaigns (tenant_id, name, slug, channel) values ((select a from x_ids), 'Fall promo', 'fall-promo', 'email');
select nx_mkt.expect((select campaign_id = (select id from public.marketing_campaigns where slug = 'fall-promo')
                      from public.marketing_touches where utm_campaign = 'fall-promo'),
  'A new campaign claims earlier touches with its name');

-- Hand-entered touch for the phone lead.
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a2');
insert into public.marketing_touches (tenant_id, contact_id, lead_id, campaign_id, kind, channel, occurred_at)
  values ((select a from x_ids), (select sam from x_f), (select sam_lead from x_l),
          (select id from public.marketing_campaigns where slug = 'spring-cleanup'), 'manual', 'offline', now() - interval '1 day 1 hour');
select nx_mkt.expect_error(format($$update public.marketing_touches set channel = 'email' where lead_id = %L$$, (select pat_lead from x_l)),
  'Touches cannot be edited');

-- Report ---------------------------------------------------------------------------------
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a3');
create temp table x_r as select public.marketing_report((select a from x_ids), now() - interval '30 days', now() + interval '1 minute') as r;
grant select on x_r to authenticated, service_role;
select nx_mkt.expect((select (r -> 'totals' ->> 'leads')::int = 2 and (r -> 'totals' ->> 'won')::int = 1
                             and (r -> 'totals' ->> 'revenue_cents')::int = 50000
                             and (r -> 'totals' ->> 'active_campaigns')::int = 1 and (r -> 'totals' ->> 'tracked_leads')::int = 2
                      from x_r),
  'Viewers can read the report; totals count leads, wins and won value');
select nx_mkt.expect((select (c ->> 'leads')::int = 2 and (c ->> 'won')::int = 1 and (c ->> 'revenue_cents')::int = 50000
                      from x_r, jsonb_array_elements(r -> 'campaigns') c where c ->> 'slug' = 'spring-cleanup'),
  'Both leads are credited to the spring campaign');
select nx_mkt.expect((select (c ->> 'leads')::int = 1 from x_r, jsonb_array_elements(r -> 'channels') c where c ->> 'channel' = 'offline'),
  'The hand-entered phone touch counts as offline');
select nx_mkt.expect((public.marketing_report((select a from x_ids), date_trunc('month', now()), date_trunc('month', now()) + interval '1 month')
                      -> 'totals' ->> 'spend_cents')::int = 31000,
  'A whole month gets all of its spend');

-- Half of a 30-day month: half its spend.
select nx_mkt.expect((public.marketing_report((select a from x_ids), date_trunc('month', now()),
                        date_trunc('month', now()) + (date_trunc('month', now()) + interval '1 month' - date_trunc('month', now())) / 2) -> 'totals' ->> 'spend_cents')::int = 15500,
  'Spend is prorated to the days of the period');

-- A touch outside the window does not count.
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.marketing_settings (tenant_id, attribution_window_days) values ((select a from x_ids), 7);
reset role;
update public.marketing_touches set occurred_at = now() - interval '20 days' where lead_id = (select pat_lead from x_l) and kind = 'form';
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a3');
select nx_mkt.expect((select (r -> 'totals' ->> 'tracked_leads')::int = 1
                      from (select public.marketing_report((select a from x_ids), now() - interval '10 days', now() + interval '1 minute') as r) q),
  'Touches older than the window are not credited');
select nx_mkt.expect_error(format($$insert into public.marketing_settings (tenant_id) values (%L) on conflict (tenant_id) do update set attribution_window_days = 30$$, (select a from x_ids)),
  'Viewers cannot change attribution settings');

select nx_mkt.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_mkt.expect_error(format($$select public.marketing_report(%L, now() - interval '1 day', now())$$, (select a from x_ids)),
  'Another business cannot read the report', 'not authorized');

-- Connections and secrets ----------------------------------------------------------------
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a1');
select nx_mkt.expect_error(format($$insert into public.integration_connections (tenant_id, provider, external_id) values (%L, 'meta', 'page1')$$, (select a from x_ids)),
  'Owners cannot write connections directly', 'permission denied');
select nx_mkt.expect_error('select * from public.integration_secrets', 'Signed-in users cannot read secrets', 'permission denied');
select nx_mkt.expect_error('select * from public.oauth_states', 'Signed-in users cannot read OAuth states', 'permission denied');
reset role;
insert into public.integration_connections (tenant_id, provider, external_id, display_name)
  values ((select a from x_ids), 'meta', 'page1', 'Acme Lawn Page');
select nx_mkt.expect((select count(*) = 1 from public.audit_log where action = 'integration.connected'), 'Connecting an account is audited');
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000a3');
select nx_mkt.expect((select count(*) = 1 from public.integration_connections), 'The team can see connection status');
select nx_mkt.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_mkt.expect((select count(*) = 0 from public.integration_connections), 'Another business cannot see them');

-- Backfill shape: older website leads became touches (checked on a fresh lead here).
reset role;
select nx_mkt.expect(app.marketing_channel(null, null, lower(substring('https://www.google.com/search?q=x' from '^https?://([^/:?#]+)')), '{}') = 'organic_search',
  'Referrer URLs from old leads reduce to a host');

select 'ALL MARKETING CHECKS PASSED' as result;
rollback;
