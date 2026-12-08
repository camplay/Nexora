-- Automation tests: who can build them, business isolation, events starting runs, filters,
-- the runner functions (claim, steps, progress, stop rules) and texting consent.
-- Runs in one transaction and ROLLS BACK, so it is safe on any database with the migrations.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/automations.sql

begin;

create schema nx_auto;

create function nx_auto.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_auto.as_service() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  execute 'set local role service_role';
end $$;

create function nx_auto.expect_error(sql text, label text, pattern text default null) returns void language plpgsql as $$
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

create function nx_auto.expect(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', label; end if;
end $$;

grant usage on schema nx_auto to authenticated, anon, service_role;
grant execute on all functions in schema nx_auto to authenticated, anon, service_role;

-- Fixtures: business A (owner, staff), business B (owner) -----------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'staff-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';

select nx_auto.as_user('00000000-0000-0000-0000-00000000000a');
create temp table x_ids as
  select (public.admin_create_tenant('Acme Lawn', 'acme-lawn')).id as a,
         (public.admin_create_tenant('Bright Detail', 'bright-detail')).id as b;
grant select on x_ids to authenticated, service_role;
select public.create_invitation((select a from x_ids), 'owner-a@nexora.test', 'owner', repeat('a', 64));
select public.create_invitation((select a from x_ids), 'staff-a@nexora.test', 'staff', repeat('c', 64));
select public.create_invitation((select b from x_ids), 'owner-b@nexora.test', 'owner', repeat('b', 64));
select public.admin_set_messaging_account((select a from x_ids), '+12085550000', null, null, 'active', 'approved', 'approved', 100);
select nx_auto.as_user('00000000-0000-0000-0000-0000000000a1'); select public.accept_invitation(repeat('a', 64));
select nx_auto.as_user('00000000-0000-0000-0000-0000000000a2'); select public.accept_invitation(repeat('c', 64));
select nx_auto.as_user('00000000-0000-0000-0000-0000000000b1'); select public.accept_invitation(repeat('b', 64));

select nx_auto.as_user('00000000-0000-0000-0000-0000000000a1');
update public.business_profiles set review_url = 'https://g.page/r/acme/review' where tenant_id = (select a from x_ids);
insert into public.contacts (tenant_id, name, phone) values ((select a from x_ids), 'Pat Lee', '+12085550101');
insert into public.services (tenant_id, name, duration_min) values ((select a from x_ids), 'Lawn mowing', 60);
reset role;
create temp table x_crm as select
  (select id from public.contacts where name = 'Pat Lee') as contact,
  (select id from public.pipelines where tenant_id = (select a from x_ids) and is_default) as pipeline,
  (select id from public.pipeline_stages where tenant_id = (select a from x_ids) and name = 'New lead') as new_stage,
  (select id from public.pipeline_stages where tenant_id = (select a from x_ids) and name = 'Estimate sent') as estimate_stage,
  (select id from public.pipeline_stages where tenant_id = (select a from x_ids) and name = 'Won') as won_stage,
  (select id from public.pipeline_stages where tenant_id = (select b from x_ids) and name = 'Won') as b_stage,
  (select id from public.services where name = 'Lawn mowing') as service;
grant select on x_crm to authenticated, service_role;
select nx_auto.expect((select b_stage is not null and new_stage is not null from x_crm), 'Fixtures found both businesses'' stages');
select nx_auto.as_user('00000000-0000-0000-0000-0000000000a1');

-- Building automations -----------------------------------------------------------------
insert into public.automations (tenant_id, name, trigger, steps) values
  ((select a from x_ids), 'Welcome new leads', 'lead_created',
   jsonb_build_array(
     jsonb_build_object('type', 'text', 'body', 'Hi {first_name}, thanks for reaching out to {business}!'),
     jsonb_build_object('type', 'wait', 'minutes', 60),
     jsonb_build_object('type', 'task', 'title', 'Call {first_name}', 'due_days', 1),
     jsonb_build_object('type', 'tag', 'tag', 'Welcomed'),
     jsonb_build_object('type', 'stage', 'stage_id', (select estimate_stage from x_crm))));
select nx_auto.expect((select not enabled and created_by = '00000000-0000-0000-0000-0000000000a1' from public.automations where name = 'Welcome new leads'),
  'New automations start turned off and record who made them');
select nx_auto.expect_error(format($$insert into public.automations (tenant_id, name, trigger, steps) values (%L, 'x', 'lead_created', '[]')$$, (select a from x_ids)),
  'An automation needs at least one step', 'automations_steps_check');
select nx_auto.expect_error(format($$insert into public.automations (tenant_id, name, trigger, steps) values (%L, 'x', 'lead_created', '[{"type":"email","to":"x"}]')$$, (select a from x_ids)),
  'Unknown step types are refused', 'automations_steps_check');
select nx_auto.expect_error(format($$insert into public.automations (tenant_id, name, trigger, steps) values (%L, 'x', 'lead_created', '[{"type":"wait","minutes":0}]')$$, (select a from x_ids)),
  'Waits must be at least a minute', 'automations_steps_check');
select nx_auto.expect_error(format($$insert into public.automations (tenant_id, name, trigger, steps) values (%L, 'x', 'lead_created', %L)$$,
  (select a from x_ids), jsonb_build_array(jsonb_build_object('type', 'stage', 'stage_id', (select b_stage from x_crm)))),
  'A step cannot move leads into another business''s stage', 'unknown stage');
select nx_auto.expect_error(format($$insert into public.automations (tenant_id, name, trigger, filter, steps) values (%L, 'x', 'lead_stage_changed', %L, '[{"type":"tag","tag":"x"}]')$$,
  (select a from x_ids), jsonb_build_object('stage_id', (select b_stage from x_crm))),
  'A filter cannot use another business''s stage', 'unknown stage');

-- Staff and other businesses ------------------------------------------------------------
select nx_auto.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_auto.expect_error(format($$insert into public.automations (tenant_id, name, trigger, steps) values (%L, 'x', 'lead_created', '[{"type":"tag","tag":"x"}]')$$, (select a from x_ids)),
  'Staff cannot create automations');
update public.automations set enabled = true;
select nx_auto.expect((select count(*) = 1 from public.automations where not enabled), 'Staff cannot turn automations on');
select nx_auto.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_auto.expect((select count(*) = 0 from public.automations), 'Business B cannot see A''s automations');
select nx_auto.expect_error(format($$insert into public.automations (tenant_id, name, trigger, steps) values (%L, 'x', 'lead_created', '[{"type":"tag","tag":"x"}]')$$, (select a from x_ids)),
  'Business B cannot add automations to A');

-- Events start runs only for enabled automations ----------------------------------------
select nx_auto.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title)
  select (select a from x_ids), contact, pipeline, new_stage, 'Before enabling' from x_crm;
select nx_auto.expect((select count(*) = 0 from public.automation_runs), 'A turned-off automation does not run');
update public.automations set enabled = true where name = 'Welcome new leads';
insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title, source)
  select (select a from x_ids), contact, pipeline, new_stage, 'Spring cleanup', 'website' from x_crm;
create temp table x_lead as select id from public.leads where title = 'Spring cleanup';
grant select on x_lead to authenticated, service_role;
select nx_auto.expect((select count(*) = 1 from public.automation_runs where lead_id = (select id from x_lead) and status = 'waiting'), 'A new lead starts the automation');

-- Filters: only website leads; only one service -------------------------------------------
insert into public.automations (tenant_id, name, trigger, filter, steps, enabled) values
  ((select a from x_ids), 'Phone leads only', 'lead_created', '{"source":"phone"}', '[{"type":"tag","tag":"phone"}]', true),
  ((select a from x_ids), 'Review after mowing', 'appointment_completed', jsonb_build_object('service_id', (select service from x_crm)),
   '[{"type":"wait","minutes":1440},{"type":"text","body":"Thanks {first_name}! Mind leaving a review? {review_link}"}]', true),
  ((select a from x_ids), 'Estimate follow-up', 'lead_stage_changed', jsonb_build_object('stage_id', (select estimate_stage from x_crm)),
   '[{"type":"wait","minutes":4320},{"type":"task","title":"Chase the estimate"}]', true);
insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title, source)
  select (select a from x_ids), contact, pipeline, new_stage, 'Website lead 2', 'website' from x_crm;
select nx_auto.expect((select count(*) = 0 from public.automation_runs r join public.automations a on a.id = r.automation_id where a.name = 'Phone leads only'),
  'A filter on source skips other sources');

-- Staff can stop a waiting run, but cannot mark it done --------------------------------------
select nx_auto.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_auto.expect_error($$update public.automation_runs set status = 'done' where lead_id = (select id from public.leads where title = 'Website lead 2')$$,
  'Staff cannot mark a run done', 'row-level security');
update public.automation_runs set status = 'stopped' where lead_id = (select id from public.leads where title = 'Website lead 2');
select nx_auto.expect((select status = 'stopped' and finished_at is not null from public.automation_runs where lead_id = (select id from public.leads where title = 'Website lead 2')), 'Staff can stop a waiting run');
select nx_auto.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_auto.expect((select count(*) = 0 from public.automation_runs), 'Business B cannot see A''s runs');

-- Only the service role runs automations --------------------------------------------------
select nx_auto.as_user('00000000-0000-0000-0000-0000000000a1');
select nx_auto.expect_error('select * from public.automation_claim(10)', 'Signed-in users cannot claim runs');
select nx_auto.expect_error(format($$select public.automation_apply(%L, '{"type":"tag","tag":"x"}')$$, gen_random_uuid()), 'Signed-in users cannot run steps');
select nx_auto.expect_error($$select public.job_secret_valid('automations', 'x')$$, 'Signed-in users cannot test job secrets');

-- The runner: claim, a text, a wait, then database steps --------------------------------------
reset role;
select public.sms_record_consent((select a from x_ids), '+12085550101', 'booking_form');
select nx_auto.as_service();
create temp table x_claim as select * from public.automation_claim(10);
select nx_auto.expect((select count(*) = 1 from x_claim), 'The runner claims the one due run');
select nx_auto.expect((select contact_phone = '+12085550101' and business_name = 'Acme Lawn' and review_url like 'https://%' and step = 0 from x_claim),
  'A claimed run carries what the steps need');
select nx_auto.expect((select count(*) = 0 from public.automation_claim(10)), 'A claimed run is not handed out twice');
do $$
declare r uuid := (select run_id from x_claim); m jsonb;
begin
  -- Step 0: text (progress saved before sending, so a crash never sends twice).
  perform public.automation_progress(r, 1, 'running', null, '{"step":0,"type":"text"}', null);
  m := public.sms_queue((select a from x_ids), '+12085550101', 'Hi Pat, thanks for reaching out to Acme Lawn!', 'automation', null, null, true);
  if m ->> 'status' <> 'simulated' then raise exception 'FAIL: automation text with consent: %', m; end if;
  -- Step 1: wait an hour.
  perform public.automation_progress(r, 2, 'waiting', now() + interval '1 hour', '{"step":1,"type":"wait"}', null);
end $$;
select nx_auto.expect((select status = 'waiting' and step = 2 and run_at > now() + interval '59 minutes' and jsonb_array_length(log) = 2 from public.automation_runs where id = (select run_id from x_claim)),
  'A wait pauses the run');
select nx_auto.expect((select count(*) = 0 from public.automation_claim(10)), 'A waiting run is not due yet');
reset role;
update public.automation_runs set run_at = now() - interval '1 minute' where id = (select run_id from x_claim);
select nx_auto.as_service();
select nx_auto.expect((select count(*) = 1 from public.automation_claim(10)), 'The run is claimed again when its wait is over');
do $$
declare r uuid := (select run_id from x_claim); res text;
begin
  res := public.automation_apply(r, '{"type":"task","title":"Call Pat","due_days":1}');
  if res <> 'task added' then raise exception 'FAIL: task step: %', res; end if;
  res := public.automation_apply(r, '{"type":"tag","tag":"Welcomed"}');
  res := public.automation_apply(r, '{"type":"tag","tag":"welcomed"}');
  res := public.automation_apply(r, jsonb_build_object('type', 'stage', 'stage_id', (select estimate_stage from x_crm)));
  if res <> 'moved to Estimate sent' then raise exception 'FAIL: stage step: %', res; end if;
  res := public.automation_apply(r, jsonb_build_object('type', 'stage', 'stage_id', (select b_stage from x_crm)));
  if res not like 'skipped%' then raise exception 'FAIL: moved into another business''s stage: %', res; end if;
  perform public.automation_progress(r, 5, 'done', null, '{"step":4,"type":"stage"}', null);
end $$;
select nx_auto.expect((select count(*) = 1 from public.tasks where title = 'Call Pat' and lead_id = (select id from x_lead)), 'The task step adds a follow-up task');
select nx_auto.expect((select tags = array['welcomed'] from public.contacts where id = (select contact from x_crm)), 'The tag step adds a tag once');
select nx_auto.expect((select status = 'done' and finished_at is not null from public.automation_runs where id = (select run_id from x_claim)), 'The run finishes');
-- Moving the lead started the "Estimate follow-up" automation.
select nx_auto.expect((select count(*) = 1 from public.automation_runs r join public.automations a on a.id = r.automation_id
  where a.name = 'Estimate follow-up' and r.lead_id = (select id from x_lead)), 'Moving a lead starts stage automations');

-- Stop rules ----------------------------------------------------------------------------
reset role;
update public.automation_runs set run_at = now() - interval '1 minute' where status = 'waiting';
update public.leads set stage_id = (select won_stage from x_crm) where id = (select id from x_lead);
select nx_auto.as_service();
select nx_auto.expect((select count(*) = 0 from public.automation_claim(10) c where c.lead_id = (select id from x_lead) and c.trigger = 'lead_stage_changed'),
  'A stage automation is not handed out once the lead moved on');
select nx_auto.expect((select status = 'stopped' and last_error = 'lead moved to another stage' from public.automation_runs r join public.automations a on a.id = r.automation_id
  where a.name = 'Estimate follow-up'), 'It stops with a reason');

-- Appointments: completed starts the review request; un-completing stops it ------------------
reset role;
insert into public.appointments (tenant_id, contact_id, service_id, service_name, starts_at, ends_at, status)
  select (select a from x_ids), contact, service, 'Lawn mowing', now() - interval '3 hours', now() - interval '2 hours', 'scheduled' from x_crm;
update public.appointments set status = 'completed';
select nx_auto.expect((select count(*) = 1 from public.automation_runs r join public.automations a on a.id = r.automation_id where a.name = 'Review after mowing'),
  'Completing a job starts the review request');
update public.appointments set status = 'scheduled';
update public.automation_runs set run_at = now() - interval '1 minute' where status = 'waiting';
select nx_auto.as_service();
select nx_auto.expect((select count(*) = 0 from public.automation_claim(10) c where c.trigger = 'appointment_completed'), 'An un-completed job does not get a review request');
select nx_auto.expect((select last_error = 'appointment no longer completed' from public.automation_runs r join public.automations a on a.id = r.automation_id where a.name = 'Review after mowing'),
  'It stops with a reason');

-- Turning an automation off stops its waiting runs ------------------------------------------
reset role;
insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title, source)
  select (select a from x_ids), contact, pipeline, new_stage, 'Late lead', 'website' from x_crm;
update public.automations set enabled = false where name = 'Welcome new leads';
select nx_auto.as_service();
select nx_auto.expect((select count(*) = 0 from public.automation_claim(10)), 'Runs of a turned-off automation are not handed out');

-- Texts: automation texts need consent ----------------------------------------------------
do $$
declare m jsonb;
begin
  m := public.sms_queue((select a from x_ids), '+12085550199', 'Hello', 'automation', null, null, true);
  if m ->> 'reason' <> 'no consent' then raise exception 'FAIL: automation text without consent: %', m; end if;
end $$;

-- The job secret --------------------------------------------------------------------------
select nx_auto.expect(not public.job_secret_valid('automations', repeat('0', 64)), 'A wrong job secret is refused');
reset role;
select nx_auto.expect(public.job_secret_valid('automations', (select secret from app.job_secrets where name = 'automations')), 'The real job secret is accepted');

reset role;
select 'ALL AUTOMATION CHECKS PASSED' as result;
rollback;
