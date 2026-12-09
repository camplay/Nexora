-- AI assistant chats and feature switches. Runs in one transaction and ROLLS BACK.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ai_assistant.sql

begin;

create schema as_test;

create function as_test.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function as_test.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;

create function as_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function as_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;

create function as_test.eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
end $$;

grant usage on schema as_test to authenticated, service_role;
grant execute on all functions in schema as_test to authenticated, service_role;

-- d1 owner, d2 viewer of A; d3 owner of B.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'owner@as.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'viewer@as.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'owner-b@as.test');
insert into public.tenants (id, name, slug) values
  ('00000000-0000-0000-0000-0000000aab01', 'Chat A', 'chat-a'),
  ('00000000-0000-0000-0000-0000000aab02', 'Chat B', 'chat-b');
insert into public.tenant_members (tenant_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000aab01', '00000000-0000-0000-0000-0000000000d1', 'owner'),
  ('00000000-0000-0000-0000-0000000aab01', '00000000-0000-0000-0000-0000000000d2', 'viewer'),
  ('00000000-0000-0000-0000-0000000aab02', '00000000-0000-0000-0000-0000000000d3', 'owner');

-- A viewer can chat; the chat is theirs alone ---------------------------------------------
select as_test.as_user('00000000-0000-0000-0000-0000000000d2');
insert into public.ai_threads (id, tenant_id, title) values ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-0000000aab01', 'Leads this week');
insert into public.ai_messages (tenant_id, thread_id, role, body) values
  ('00000000-0000-0000-0000-0000000aab01', '00000000-0000-0000-0000-00000000ab01', 'user', 'How many new leads this week?');
select as_test.eq((select count(*) from public.ai_messages), 1::bigint, 'author sees own chat');
select as_test.expect_error($$insert into public.ai_threads (tenant_id, user_id, title)
  values ('00000000-0000-0000-0000-0000000aab01', '00000000-0000-0000-0000-0000000000d1', 'x')$$, 'cannot create a chat as someone else');
select as_test.expect_error($$insert into public.ai_threads (tenant_id, title) values ('00000000-0000-0000-0000-0000000aab02', 'x')$$,
  'cannot chat in another business');

select as_test.as_user('00000000-0000-0000-0000-0000000000d1');
select as_test.eq((select count(*) from public.ai_threads), 0::bigint, 'even the owner cannot read a member''s chat');
select as_test.eq((select count(*) from public.ai_messages), 0::bigint, 'or its messages');
select as_test.expect_error($$insert into public.ai_messages (tenant_id, thread_id, role, body)
  values ('00000000-0000-0000-0000-0000000aab01', '00000000-0000-0000-0000-00000000ab01', 'assistant', 'fake')$$, 'cannot write into another person''s chat');

select as_test.as_user('00000000-0000-0000-0000-0000000000d3');
select as_test.expect_error($$insert into public.ai_messages (tenant_id, thread_id, role, body)
  values ('00000000-0000-0000-0000-0000000aab02', '00000000-0000-0000-0000-00000000ab01', 'user', 'x')$$, 'cannot attach a message to another business''s chat');

-- Feature switches -------------------------------------------------------------------------
select as_test.as_user('00000000-0000-0000-0000-0000000000d2');
select as_test.expect_error($$select public.ai_set_background('00000000-0000-0000-0000-0000000aab01', 'lead_response', true)$$, 'viewer cannot switch features');
select as_test.as_user('00000000-0000-0000-0000-0000000000d1');
select as_test.expect_error($$select public.ai_set_background('00000000-0000-0000-0000-0000000aab01', 'nope', true)$$, 'unknown feature');
select as_test.expect_error($$select public.ai_set_background('00000000-0000-0000-0000-0000000aab01', 'assistant', true)$$, 'assistant has no automatic runs');
select public.ai_set_background('00000000-0000-0000-0000-0000000aab01', 'lead_response', true);
select as_test.as_postgres();
select as_test.eq((select background ->> 'lead_response' from public.ai_settings where tenant_id = '00000000-0000-0000-0000-0000000aab01'), 'true', 'switched on');
select as_test.eq((select coalesce(features ->> 'lead_response', 'unset') from public.ai_settings where tenant_id = '00000000-0000-0000-0000-0000000aab01'), 'unset',
  'automatic switch leaves manual use alone');
select as_test.eq((select background_allowed from public.ai_features where key = 'assistant'), false, 'assistant never runs in the background');

-- Old chats are removed by the nightly job -------------------------------------------------
update public.ai_threads set updated_at = now() - interval '181 days' where id = '00000000-0000-0000-0000-00000000ab01';
select as_test.as_service();
select as_test.eq((public.ai_maintenance() ->> 'chats_removed')::integer, 1, 'chat older than 180 days deleted');
select as_test.as_postgres();
select as_test.eq((select count(*) from public.ai_messages where thread_id = '00000000-0000-0000-0000-00000000ab01'), 0::bigint, 'with its messages');

select 'ALL AI ASSISTANT CHECKS PASSED';
rollback;
