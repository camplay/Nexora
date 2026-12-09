-- The "Ask AI" automation step: accepted by the step check, with its limits.
-- Runs inside one transaction and ROLLS BACK. Any failed check raises an exception.

begin;

create schema aas_test;
create function aas_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;
create function aas_test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', label; end if;
end $$;

select aas_test.ok(app.automation_steps_ok('[{"type":"ai","task":"follow_up","instructions":"Mention the free estimate."}]'), 'AI step accepted');
select aas_test.ok(app.automation_steps_ok('[{"type":"wait","minutes":60},{"type":"ai","task":"reply"}]'), 'instructions are optional');
select aas_test.ok(not app.automation_steps_ok('[{"type":"ai","task":"send_money"}]'), 'unknown AI task refused');
select aas_test.ok(not app.automation_steps_ok('[{"type":"ai"}]'), 'AI task required');
select aas_test.ok(not app.automation_steps_ok(jsonb_build_array(jsonb_build_object('type', 'ai', 'task', 'summarize', 'instructions', repeat('x', 301)))), 'long instructions refused');
-- The earlier step types still work, and still have their limits.
select aas_test.ok(app.automation_steps_ok('[{"type":"text","body":"Hi"},{"type":"tag","tag":"vip"}]'), 'other steps still accepted');
select aas_test.ok(not app.automation_steps_ok('[{"type":"text","body":""}]'), 'empty text still refused');
select aas_test.ok(not app.automation_steps_ok('[{"type":"send_email"}]'), 'unknown step still refused');

insert into public.tenants (id, name, slug) values ('00000000-0000-0000-0000-0000000aa500', 'Step A', 'step-a');
insert into public.automations (tenant_id, name, trigger, steps)
  values ('00000000-0000-0000-0000-0000000aa500', 'AI follow-up', 'lead_created', '[{"type":"ai","task":"follow_up","instructions":""}]');
select aas_test.expect_error($$insert into public.automations (tenant_id, name, trigger, steps)
  values ('00000000-0000-0000-0000-0000000aa500', 'bad', 'lead_created', '[{"type":"ai","task":"nope"}]')$$, 'table check refuses a bad AI step');

select aas_test.ok((select background_allowed and min_role = 'staff' from public.ai_features where key = 'automation_ai'), 'AI step feature can run in the background');

select 'ALL AI AUTOMATION STEP CHECKS PASSED';
rollback;
