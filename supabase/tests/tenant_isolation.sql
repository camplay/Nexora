-- Tenant isolation tests. Runs inside one transaction and ROLLS BACK, so it is safe to run
-- against any database that has the migrations applied (local, CI, or a staging project).
-- Any failed check raises an exception and stops the script with a non-zero exit.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/tenant_isolation.sql

begin;

create schema nx_test;

create function nx_test.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_test.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function nx_test.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been refused)', label;
end $$;

create function nx_test.expect_count(sql text, expected bigint, label text) returns void language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || sql || ') q' into n;
  if n <> expected then
    raise exception 'FAIL: % (expected % rows, got %)', label, expected, n;
  end if;
end $$;

grant usage on schema nx_test to authenticated, anon, service_role;
grant execute on all functions in schema nx_test to authenticated, anon, service_role;

-- Fixture users ------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'staff-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';

-- Admin creates two businesses and invites owners -----------------------------
select nx_test.as_user('00000000-0000-0000-0000-00000000000a');
create temp table t_ids as
  select (public.admin_create_tenant('Acme Lawn', 'acme-lawn')).id as a,
         (public.admin_create_tenant('Bright Detail', 'bright-detail')).id as b;
select public.create_invitation((select a from t_ids), 'owner-a@nexora.test', 'owner', repeat('a', 64));
select public.create_invitation((select b from t_ids), 'owner-b@nexora.test', 'owner', repeat('b', 64));

select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
select public.accept_invitation(repeat('a', 64));
select public.create_invitation((select a from t_ids), 'staff-a@nexora.test', 'staff', repeat('c', 64));

select nx_test.as_user('00000000-0000-0000-0000-0000000000b1');
select public.accept_invitation(repeat('b', 64));
select nx_test.expect_error($$select public.accept_invitation(repeat('c', 64))$$,
  'B cannot accept an invitation addressed to someone else');

select nx_test.as_user('00000000-0000-0000-0000-0000000000a2');
select public.accept_invitation(repeat('c', 64));

-- Owner B: sees only tenant B ------------------------------------------------
select nx_test.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_test.expect_count('select * from public.tenants', 1, 'B sees exactly one tenant');
select nx_test.expect_count(format('select * from public.tenants where id = %L', (select a from t_ids)), 0,
  'B cannot read tenant A');
select nx_test.expect_count(format('select * from public.business_profiles where tenant_id = %L', (select a from t_ids)), 0,
  'B cannot read A business profile');
select nx_test.expect_count(format('select * from public.tenant_members where tenant_id = %L', (select a from t_ids)), 0,
  'B cannot read A members');
select nx_test.expect_count(format('select * from public.invitations where tenant_id = %L', (select a from t_ids)), 0,
  'B cannot read A invitations');
select nx_test.expect_count(format('select * from public.audit_log where tenant_id = %L', (select a from t_ids)), 0,
  'B cannot read A audit log');
select nx_test.expect_count($$select * from public.profiles where email like '%-a@nexora.test'$$, 0,
  'B cannot read profiles of A people');
select nx_test.expect_count('select * from public.admin_impersonations', 0, 'B cannot read impersonations');

-- B cannot change A's data (updates silently match zero rows under RLS) ------------
update public.tenants set name = 'pwned' where id = (select a from t_ids);
update public.business_profiles set phone = 'pwned' where tenant_id = (select a from t_ids);

select nx_test.expect_error(format($$insert into public.tenant_members (tenant_id, user_id, role) values (%L, %L, 'owner')$$,
  (select a from t_ids), '00000000-0000-0000-0000-0000000000b1'), 'B cannot add self to A');
select nx_test.expect_error(format($$insert into public.tenants (name, slug) values ('x', 'x')$$), 'B cannot insert tenants directly');
select nx_test.expect_error(format($$delete from public.tenants where id = %L$$, (select a from t_ids)), 'B cannot delete tenants');
select nx_test.expect_error(format($$update public.tenants set status = 'active' where id = %L$$, (select b from t_ids)),
  'Owner cannot change own tenant status');
select nx_test.expect_error($$update public.profiles set is_platform_admin = true where id = auth.uid()$$,
  'User cannot make self platform admin');
select nx_test.expect_error(format($$select public.create_invitation(%L, 'x@nexora.test', 'owner', repeat('d', 64))$$,
  (select a from t_ids)), 'B cannot invite into A');
select nx_test.expect_error(format($$select public.set_member_role(%L, %L, 'viewer')$$,
  (select a from t_ids), '00000000-0000-0000-0000-0000000000a2'), 'B cannot change A roles');
select nx_test.expect_error(format($$select public.remove_member(%L, %L)$$,
  (select a from t_ids), '00000000-0000-0000-0000-0000000000a2'), 'B cannot remove A members');
select nx_test.expect_error(format($$select public.admin_create_tenant('x', 'x-co')$$), 'B cannot create tenants');
select nx_test.expect_error(format($$select public.admin_set_tenant_status(%L, 'suspended')$$, (select a from t_ids)),
  'B cannot suspend A');
select nx_test.expect_error(format($$select public.start_impersonation(%L, 'curious')$$, (select a from t_ids)),
  'B cannot impersonate');
select nx_test.expect_error(format($$select public.record_audit_event(%L, 'data.export')$$, (select a from t_ids)),
  'B cannot write audit entries for A');

select nx_test.as_postgres();
do $$ begin
  if exists (select 1 from public.tenants where name = 'pwned') then raise exception 'FAIL: B renamed A'; end if;
  if exists (select 1 from public.business_profiles where phone = 'pwned') then raise exception 'FAIL: B edited A profile'; end if;
end $$;

-- Staff in A: can read A, cannot manage A --------------------------------------
select nx_test.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_test.expect_count('select * from public.tenants', 1, 'Staff A sees tenant A');
select nx_test.expect_count('select * from public.invitations', 0, 'Staff cannot read invitations');
select nx_test.expect_error(format($$select public.create_invitation(%L, 'y@nexora.test', 'staff', repeat('e', 64))$$,
  (select a from t_ids)), 'Staff cannot invite');
update public.business_profiles set phone = 'staff-edit' where tenant_id = (select a from t_ids);
select nx_test.as_postgres();
do $$ begin
  if exists (select 1 from public.business_profiles where phone = 'staff-edit') then
    raise exception 'FAIL: staff edited business profile'; end if;
end $$;

-- Owner A: can manage A; last owner cannot be removed ------------------------------
select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
update public.business_profiles set phone = '208-555-0100' where tenant_id = (select a from t_ids);
select nx_test.expect_count($$select * from public.business_profiles where phone = '208-555-0100'$$, 1, 'Owner A edits A profile');
select nx_test.expect_error(format($$select public.remove_member(%L, %L)$$,
  (select a from t_ids), '00000000-0000-0000-0000-0000000000a1'), 'Last owner cannot be removed');

-- Websites: owner A builds a site; B, staff and anonymous visitors are kept out -------
select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.sites (tenant_id, name, slug) values ((select a from t_ids), 'Acme Lawn', 'acme-lawn-site');
create temp table t_site as select id from public.sites where slug = 'acme-lawn-site';
grant select on t_site, t_ids to authenticated, anon;
insert into public.pages (tenant_id, site_id, path, title, sections)
  values ((select a from t_ids), (select id from t_site), '', 'Home',
          '[{"type":"hero","data":{"heading":"Published words"}}]');
select nx_test.expect_count('select * from public.sites', 1, 'Owner A sees own site');

select nx_test.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_test.expect_error(format($$insert into public.sites (tenant_id, name, slug) values (%L, 'x', 'staff-site')$$,
  (select a from t_ids)), 'Staff cannot create sites');
select nx_test.expect_error(format($$select public.publish_site(%L)$$, (select id from t_site)), 'Staff cannot publish');

select nx_test.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_test.expect_count('select * from public.sites', 0, 'B cannot read A sites');
select nx_test.expect_count('select * from public.pages', 0, 'B cannot read A pages');
select nx_test.expect_error(format($$insert into public.pages (tenant_id, site_id, path, title) values (%L, %L, 'evil', 'x')$$,
  (select a from t_ids), (select id from t_site)), 'B cannot add a page to A site as A');
select nx_test.expect_error(format($$insert into public.pages (tenant_id, site_id, path, title) values (%L, %L, 'evil', 'x')$$,
  (select b from t_ids), (select id from t_site)), 'B cannot attach a B page to A site');
select nx_test.expect_error(format($$insert into public.sites (tenant_id, name, slug) values (%L, 'x', 'b-into-a')$$,
  (select a from t_ids)), 'B cannot create a site for A');
update public.pages set title = 'pwned' where site_id = (select id from t_site);
delete from public.pages where site_id = (select id from t_site);
select nx_test.expect_error(format($$select public.publish_site(%L)$$, (select id from t_site)), 'B cannot publish A site');
select nx_test.expect_error(format($$select public.unpublish_site(%L)$$, (select id from t_site)), 'B cannot unpublish A site');
select nx_test.expect_error(format($$select public.admin_add_domain(%L, 'evil.example.com')$$, (select id from t_site)),
  'B cannot add domains');
select nx_test.expect_error(format($$insert into public.page_versions (tenant_id, page_id, content) select %L, id, '{}' from public.pages$$,
  (select a from t_ids)), 'B cannot write versions');

select nx_test.as_postgres();
do $$ begin
  if not exists (select 1 from public.pages where title = 'Home') then raise exception 'FAIL: B deleted or renamed A page'; end if;
end $$;

-- Not published yet: the public sees nothing
set local role anon;
select nx_test.expect_error('select * from public.sites', 'anon cannot read sites table');
select nx_test.expect_error('select * from public.pages', 'anon cannot read pages table');
do $$ begin
  if public.site_public('acme-lawn-site') is not null then raise exception 'FAIL: unpublished site is public'; end if;
end $$;
reset role;

-- Owner A publishes, then edits the draft: the public sees only the published words
select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
select public.publish_site((select id from t_site));
update public.pages set sections = '[{"type":"hero","data":{"heading":"Draft words"}}]' where site_id = (select id from t_site);
select nx_test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_add_domain((select id from t_site), 'www.acme-lawn.test', true);

set local role anon;
do $$ declare site jsonb; pg jsonb; begin
  site := public.site_public('acme-lawn-site');
  if site is null then raise exception 'FAIL: published site not public'; end if;
  if public.site_public('www.acme-lawn.test') ->> 'id' <> site ->> 'id' then raise exception 'FAIL: hostname lookup'; end if;
  if site ->> 'primary_domain' <> 'www.acme-lawn.test' then raise exception 'FAIL: primary domain'; end if;
  pg := public.site_public_page((site ->> 'id')::uuid, '');
  if pg::text not like '%Published words%' or pg::text like '%Draft words%' then
    raise exception 'FAIL: public page shows draft content: %', pg; end if;
  if public.site_public_page((site ->> 'id')::uuid, 'missing') is not null then raise exception 'FAIL: missing page'; end if;
end $$;
reset role;

-- Image library: each business's files sit in its own folder ------------------------
select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
insert into storage.objects (bucket_id, name) values ('site-media', (select a from t_ids) || '/lawn-1.webp');
select nx_test.expect_count('select * from storage.objects where bucket_id = ''site-media''', 1, 'Owner A sees own image');
create temp table t_dom as select id from public.domains where hostname = 'www.acme-lawn.test';
grant select on t_dom to authenticated;
select nx_test.expect_error(format($$insert into storage.objects (bucket_id, name) values ('site-media', %L)$$,
  (select b from t_ids) || '/a-into-b.webp'), 'Owner A cannot upload into B folder');
select nx_test.expect_error(format($$insert into storage.objects (bucket_id, name) values ('site-media', %L)$$,
  (select a from t_ids) || '/evil.svg'), 'SVG files are refused');
select nx_test.expect_error($$insert into storage.objects (bucket_id, name) values ('site-media', 'no-folder.webp')$$,
  'Files outside a business folder are refused');
do $$ begin
  if public.media_usage('lawn-1.webp') <> 0 then raise exception 'FAIL: unused image counted as used'; end if;
  update public.pages set sections = '[{"type":"hero","data":{"image":"https://x/lawn-1.webp"}}]'
    where site_id = (select id from t_site);
  if public.media_usage('lawn-1.webp') <> 1 then raise exception 'FAIL: image in a draft not counted'; end if;
end $$;

-- Staff can add photos for their page edits (customer editor), but not delete images.
select nx_test.as_user('00000000-0000-0000-0000-0000000000a2');
insert into storage.objects (bucket_id, name) values ('site-media', (select a from t_ids) || '/staff.webp');
delete from storage.objects where bucket_id = 'site-media';
select nx_test.expect_count('select * from storage.objects where bucket_id = ''site-media'' and name like ''%/staff.webp''', 1, 'Staff cannot delete images');
select nx_test.expect_error(format($$insert into storage.objects (bucket_id, name) values ('site-media', %L)$$,
  (select b from t_ids) || '/staff-into-b.webp'), 'Staff A cannot upload into B folder');

select nx_test.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_test.expect_count('select * from storage.objects where bucket_id = ''site-media''', 0, 'B cannot list A images');
select nx_test.expect_error(format($$insert into storage.objects (bucket_id, name) values ('site-media', %L)$$,
  (select a from t_ids) || '/b-into-a.webp'), 'B cannot upload into A folder');
delete from storage.objects where bucket_id = 'site-media';
do $$ begin
  if public.media_usage('lawn-1.webp') <> 0 then raise exception 'FAIL: B can see where A uses images'; end if;
end $$;
select nx_test.expect_error(format($$select public.admin_set_domain_status(%L, 'active', '{}')$$, (select id from t_dom)),
  'B cannot set domain status');

set local role anon;
select nx_test.expect_count('select * from storage.objects', 0, 'anon cannot list images');
reset role;
select nx_test.as_postgres();
do $$ begin
  if not exists (select 1 from storage.objects where name like '%/lawn-1.webp') then raise exception 'FAIL: B deleted A image'; end if;
end $$;

select nx_test.as_user('00000000-0000-0000-0000-00000000000a');
do $$ declare d public.domains; begin
  select * into d from public.domains where hostname = 'www.acme-lawn.test';
  d := public.admin_set_domain_status(d.id, 'active', '{"configured_by":"CNAME"}');
  if d.status <> 'active' or d.verified_at is null then raise exception 'FAIL: admin domain status update'; end if;
end $$;

select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
delete from storage.objects where bucket_id = 'site-media';
select nx_test.expect_count('select * from storage.objects where bucket_id = ''site-media''', 0, 'Owner A can delete own image');

-- CRM: contacts, leads, timeline and tasks stay inside each business -------------------
select nx_test.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_test.expect_count('select * from public.pipelines where is_default', 1, 'Staff A sees the default pipeline');
select nx_test.expect_count('select * from public.pipeline_stages', 6, 'Default pipeline has six stages');
insert into public.contacts (tenant_id, name, email, phone, tags)
  values ((select a from t_ids), 'Maria Delgado', 'maria@example.com', '+12085550101', '{vip}');
create temp table t_crm as select
  (select id from public.contacts where email = 'maria@example.com') as contact,
  (select id from public.pipelines where is_default) as pipeline,
  (select id from public.pipeline_stages where position = 0) as first_stage,
  (select id from public.pipeline_stages where kind = 'won') as won_stage;
grant select on t_crm to authenticated, anon;
insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title, value_cents)
  select (select a from t_ids), contact, pipeline, first_stage, 'Spring aeration', 25000 from t_crm;
insert into public.activities (tenant_id, contact_id, type, body)
  select (select a from t_ids), contact, 'note', 'Prefers texts' from t_crm;
insert into public.tasks (tenant_id, contact_id, title, due_at)
  select (select a from t_ids), contact, 'Call back', now() + interval '1 day' from t_crm;
select nx_test.expect_count($$select * from public.activities where type = 'created'$$, 1, 'Creating a lead is logged');
select nx_test.expect_count($$select * from public.activities where type = 'note' and actor_id = '00000000-0000-0000-0000-0000000000a2'$$, 1,
  'Notes are stamped with their real author');
select nx_test.expect_error(format($$insert into public.activities (tenant_id, contact_id, type, body) values (%L, %L, 'stage_change', 'fake')$$,
  (select a from t_ids), (select contact from t_crm)), 'Staff cannot forge system timeline entries');
select nx_test.expect_error(format($$insert into public.contacts (tenant_id, name, email) values (%L, 'Dup', 'maria@example.com')$$,
  (select a from t_ids)), 'Duplicate email in one business is refused');
update public.leads set stage_id = (select won_stage from t_crm);
select nx_test.expect_count('select * from public.leads where closed_at is not null', 1, 'Moving to Won closes the lead');
select nx_test.expect_count($$select * from public.activities where type = 'stage_change' and meta ->> 'to' = 'Won'$$, 1, 'Stage moves are logged');
delete from public.contacts;
select nx_test.expect_count('select * from public.contacts', 1, 'Staff cannot delete contacts');
select nx_test.expect_error(format($$insert into public.pipeline_stages (tenant_id, pipeline_id, name) values (%L, %L, 'x')$$,
  (select a from t_ids), (select pipeline from t_crm)), 'Staff cannot change the pipeline');
select nx_test.expect_error(format($$insert into public.tasks (tenant_id, title, assigned_to) values (%L, 'x', '00000000-0000-0000-0000-0000000000b1')$$,
  (select a from t_ids)), 'Tasks cannot be assigned to people outside the business');

select nx_test.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_test.expect_count('select * from public.contacts', 0, 'B cannot read A contacts');
select nx_test.expect_count('select * from public.leads', 0, 'B cannot read A leads');
select nx_test.expect_count('select * from public.activities', 0, 'B cannot read A timeline');
select nx_test.expect_count('select * from public.tasks', 0, 'B cannot read A tasks');
select nx_test.expect_count('select * from public.pipeline_stages', 6, 'B sees only its own six stages');
select nx_test.expect_error(format($$insert into public.contacts (tenant_id, name) values (%L, 'evil')$$, (select a from t_ids)),
  'B cannot add contacts to A');
insert into public.contacts (tenant_id, name, email) values ((select b from t_ids), 'Maria at B', 'maria@example.com');
select nx_test.expect_count('select * from public.contacts', 1, 'The same email can exist in another business');
select nx_test.expect_error(format($$insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title)
  select %L, %L, id, (select id from public.pipeline_stages where position = 0), 'steal' from public.pipelines$$,
  (select b from t_ids), (select contact from t_crm)), 'B cannot attach a lead to A contact');
select nx_test.expect_error(format($$insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title)
  select %L, c.id, p.id, %L, 'cross' from public.contacts c, public.pipelines p$$,
  (select b from t_ids), (select first_stage from t_crm)), 'B cannot use A pipeline stage');
select nx_test.expect_error(format($$insert into public.activities (tenant_id, contact_id, type, body) values (%L, %L, 'note', 'x')$$,
  (select b from t_ids), (select contact from t_crm)), 'B cannot write on A timeline');
update public.contacts set name = 'pwned' where id = (select contact from t_crm);
update public.leads set title = 'pwned';
delete from public.activities; delete from public.tasks; delete from public.leads;
set local role anon;
select nx_test.expect_error('select * from public.contacts', 'anon cannot read contacts');
select nx_test.expect_error('select * from public.leads', 'anon cannot read leads');
reset role;
select nx_test.as_postgres();
do $$ begin
  if exists (select 1 from public.contacts where name = 'pwned') or exists (select 1 from public.leads where title = 'pwned')
     or (select count(*) from public.activities a join t_crm on a.contact_id = t_crm.contact) < 3
     or not exists (select 1 from public.tasks t join t_crm on t.contact_id = t_crm.contact) then
    raise exception 'FAIL: B changed A CRM data'; end if;
end $$;

select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
delete from public.leads;
select nx_test.expect_count($$select * from public.activities where type = 'stage_change'$$, 1, 'Deleting a lead keeps its history');

-- AI usage and credits (20261209010000): requests are logged by ai_reserve, which checks
-- membership and role; usage, wallets and the ledger are read-only to members; provider
-- costs and prices are platform-admin only. supabase/tests/ai_wallet.sql covers the money.
select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ declare r jsonb; begin
  r := public.ai_reserve((select a from t_ids), 'field_rewrite', 'claude-sonnet-5-5', 1000, 500);
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'insufficient_credits' then raise exception 'FAIL: reserve without credits: %', r; end if;
end $$;
select nx_test.expect_count('select * from public.ai_usage', 1, 'Owner A sees own refused AI request');
select nx_test.expect_count('select * from public.ai_wallets', 1, 'Owner A sees own wallet');
select nx_test.expect_error($$insert into public.ai_usage (tenant_id, feature, model, input_tokens, output_tokens)
  select a, 'field_rewrite', 'x', 0, 0 from t_ids$$, 'Owner A cannot insert AI usage directly');
select nx_test.expect_error($$update public.ai_wallets set allowance_units = 999999999$$, 'Owner A cannot change the wallet');
select nx_test.expect_error($$insert into public.ai_credit_lots (tenant_id, source, units_granted, units_left, expires_at)
  select a, 'adjustment', 1000, 1000, now() + interval '1 year' from t_ids$$, 'Owner A cannot add credits');
select nx_test.expect_error(format($$select public.ai_reserve(%L, 'field_rewrite', 'claude-sonnet-5-5', 10, 10)$$, (select b from t_ids)),
  'Owner A cannot use AI for B');
select nx_test.expect_error(format($$select public.ai_settle(id, 'succeeded', 'claude-sonnet-5-5', 1, 1) from public.ai_usage where tenant_id = %L$$, (select a from t_ids)),
  'Owner A cannot settle their own requests');
select nx_test.expect_error(format($$select public.ai_start_period(%L, 'pro', now(), now() + interval '1 month', 'manual', 'x')$$, (select a from t_ids)),
  'Owner A cannot grant themselves an allowance');
select nx_test.expect_error(format($$select public.ai_admin_adjust(%L, 1000, 'free credits')$$, (select a from t_ids)),
  'Owner A cannot adjust credits');
select nx_test.expect_count('select * from public.ai_provider_costs', 0, 'Owner A cannot read provider costs');
select nx_test.expect_count('select * from public.ai_model_prices', 0, 'Owner A cannot read provider prices');
select nx_test.expect_count('select * from public.platform_flags', 0, 'Owner A cannot read platform flags');
select nx_test.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_test.expect_error(format($$select public.ai_reserve(%L, 'field_rewrite', 'claude-sonnet-5-5', 10, 10)$$, (select a from t_ids)),
  'Staff cannot use website AI');
select nx_test.expect_count('select * from public.ai_wallets', 0, 'Staff cannot read the wallet details');
select nx_test.expect_count('select * from public.ai_usage', 0, 'Staff cannot read the owner AI requests');
do $$ begin
  if (public.ai_wallet_summary((select a from t_ids)) ->> 'available_units') is null then raise exception 'FAIL: staff balance'; end if;
  if (public.ai_wallet_summary((select a from t_ids)) ->> 'plan') is not null then raise exception 'FAIL: staff sees plan details'; end if;
end $$;
select nx_test.expect_error(format($$select public.ai_set_enabled(%L, false)$$, (select a from t_ids)), 'Staff cannot switch AI off');
select nx_test.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_test.expect_count('select * from public.ai_usage', 0, 'B cannot read A AI usage');
select nx_test.expect_count(format('select * from public.ai_wallets where tenant_id = %L', (select a from t_ids)), 0, 'B cannot read A wallet');
select nx_test.expect_count(format('select * from public.ai_credit_ledger where tenant_id = %L', (select a from t_ids)), 0, 'B cannot read A ledger');
select nx_test.expect_error(format($$select public.ai_wallet_summary(%L)$$, (select a from t_ids)), 'B cannot read A balance');
select nx_test.expect_error(format($$select public.ai_set_enabled(%L, false)$$, (select a from t_ids)), 'B cannot switch A AI off');
-- Website contact form ---------------------------------------------------------------
-- Only the server (service role) may submit; it creates or matches the contact in the
-- site's own business, opens a lead and logs the message.
grant select on t_site, t_crm, t_ids to service_role;
set local role anon;
select nx_test.expect_error(format($$select public.submit_site_form(%L, 'x', 'x@example.com', null, 'hi', null, '/', '{}', null)$$,
  (select id from t_site)), 'anon cannot call submit_site_form directly');
reset role;
select nx_test.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_test.expect_error(format($$select public.submit_site_form(%L, 'x', 'x@example.com', null, 'hi', null, '/', '{}', null)$$,
  (select id from t_site)), 'signed-in users cannot call submit_site_form directly');
select nx_test.as_postgres();
set local role service_role;
create temp table t_form as select
  public.submit_site_form((select id from t_site), 'Maria D', 'MARIA@example.com', null, 'Need a quote', 'Aeration', '/services',
    jsonb_build_object('utm_source', 'google', 'evil', 'x'), 'ip1') as existing,
  public.submit_site_form((select id from t_site), 'New Person', null, '+12085550177', 'Call me', null, '/', '{}', 'ip2') as fresh;
reset role;
do $$
declare f record;
begin
  select * into f from t_form;
  if (f.existing ->> 'contact_id')::uuid <> (select contact from t_crm) then raise exception 'FAIL: form did not match the existing contact by email'; end if;
  if (f.existing ->> 'new_contact')::boolean then raise exception 'FAIL: form duplicated an existing contact'; end if;
  if not (f.fresh ->> 'new_contact')::boolean then raise exception 'FAIL: form did not create a new contact'; end if;
  if (f.fresh ->> 'tenant_id')::uuid <> (select a from t_ids) then raise exception 'FAIL: form landed in the wrong business'; end if;
  if (select count(*) from public.leads where source = 'website' and tenant_id = (select a from t_ids)) <> 2 then
    raise exception 'FAIL: form did not open leads'; end if;
  if (select utm from public.leads where id = (f.existing ->> 'lead_id')::uuid) <> jsonb_build_object('utm_source', 'google') then
    raise exception 'FAIL: unknown tracking keys were stored'; end if;
  if (select source_page from public.leads where id = (f.existing ->> 'lead_id')::uuid) <> '/services' then
    raise exception 'FAIL: source page missing'; end if;
  if (select count(*) from public.activities where type = 'form') <> 2 then raise exception 'FAIL: form message not on the timeline'; end if;
  if not (f.existing -> 'notify') ? 'owner-a@nexora.test' or (f.existing -> 'notify') ? 'owner-b@nexora.test' then
    raise exception 'FAIL: wrong people notified'; end if;
  if (select count(*) from public.contacts where tenant_id = (select b from t_ids)) <> 1 then raise exception 'FAIL: form touched business B'; end if;
end $$;
set local role service_role;
select public.submit_site_form((select id from t_site), 'Maria D', 'maria@example.com', null, 'Again', 'Aeration', '/services', '{}', 'ip1');
reset role;
select nx_test.expect_count($$select * from public.leads where source = 'website'$$, 2, 'A repeat message within the hour joins the open lead');
set local role service_role;
select public.submit_site_form((select id from t_site), 'Spam', 'spam@example.com', null, 'x', null, '/', '{}', 'ip9') from generate_series(1, 5);
select nx_test.expect_error(format($$select public.submit_site_form(%L, 'Spam', 'spam@example.com', null, 'x', null, '/', '{}', 'ip9')$$,
  (select id from t_site)), 'More than 5 messages in 10 minutes from one visitor are refused');
select nx_test.expect_error(format($$select public.submit_site_form(%L, 'No contact', null, null, 'x', null, '/', '{}', null)$$,
  (select id from t_site)), 'A message needs an email or phone');
select nx_test.expect_error(format($$select public.submit_site_form(%L, 'Bad', null, '555-1234', 'x', null, '/', '{}', null)$$,
  (select id from t_site)), 'Unformatted phone numbers are refused');
reset role;
select nx_test.as_user('00000000-0000-0000-0000-0000000000b1');
select nx_test.expect_count('select * from public.form_submissions', 0, 'B cannot read A form submissions');
select nx_test.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_test.expect_count('select * from public.form_submissions', 8, 'A staff can read their form submissions');
select nx_test.expect_error($$insert into public.form_submissions (tenant_id, site_id) select tenant_id, site_id from public.form_submissions limit 1$$,
  'Members cannot write form submissions');
select nx_test.as_postgres();

-- Suspended tenant becomes read-only for its members ------------------------------
select nx_test.as_user('00000000-0000-0000-0000-00000000000a');
select public.admin_set_tenant_status((select a from t_ids), 'suspended', 'test');
select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
update public.business_profiles set phone = 'while-suspended' where tenant_id = (select a from t_ids);
select nx_test.expect_count('select * from public.tenants', 1, 'Suspended owner can still read');
set local role anon;
do $$ begin
  if public.site_public('acme-lawn-site') is not null then raise exception 'FAIL: suspended business site still public'; end if;
end $$;
reset role;
select nx_test.as_postgres();
set local role service_role;
select nx_test.expect_error(format($$select public.submit_site_form(%L, 'Late', 'late@example.com', null, 'x', null, '/', '{}', null)$$,
  (select id from t_site)), 'A suspended business does not accept website messages');
reset role;
do $$ begin
  if exists (select 1 from public.business_profiles where phone = 'while-suspended') then
    raise exception 'FAIL: suspended tenant was writable'; end if;
end $$;

-- Platform admin: sees everything, impersonation is audited ---------------------------
select nx_test.as_user('00000000-0000-0000-0000-00000000000a');
select nx_test.expect_count(format('select * from public.tenants where id in (%L, %L)', (select a from t_ids), (select b from t_ids)), 2,
  'Admin sees both tenants');
select public.start_impersonation((select b from t_ids), 'support request');
select nx_test.as_postgres();
select nx_test.expect_count(format($$select * from public.audit_log where action = 'impersonation.started' and tenant_id = %L$$, (select b from t_ids)), 1,
  'Impersonation is audited');

-- Anonymous visitors see nothing ------------------------------------------------
set local role anon;
select nx_test.expect_error('select * from public.tenants', 'anon cannot read tenants');
select nx_test.expect_error('select * from public.profiles', 'anon cannot read profiles');
select nx_test.expect_error($$select public.admin_create_tenant('x', 'y')$$, 'anon cannot call admin functions');
reset role;

-- Every public table has RLS forced on ------------------------------------------
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
             and (not c.relrowsecurity or not c.relforcerowsecurity) loop
    raise exception 'FAIL: table public.% does not have RLS enabled and forced', r.relname;
  end loop;
end $$;

-- Every public table except the platform-level ones carries tenant_id -------------
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
             and c.relname not in ('tenants', 'profiles', 'plans', 'stripe_events', 'platform_flags', 'ai_features', 'ai_model_prices', 'ai_action_types', 'ai_cost_reconciliations')
             and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped) loop
    raise exception 'FAIL: table public.% has no tenant_id column', r.relname;
  end loop;
end $$;

-- Security hardening (20261208090000) ---------------------------------------------
select nx_test.as_postgres();
-- Audit entries: staff can't write them; admins only website/media event names.
select nx_test.as_user('00000000-0000-0000-0000-0000000000a2');
select nx_test.expect_error(format($$select public.record_audit_event(%L, 'site.updated')$$, (select a from t_ids)),
  'Staff cannot write audit entries');
select nx_test.as_user('00000000-0000-0000-0000-0000000000a1');
select public.record_audit_event((select a from t_ids), 'site.updated');
select nx_test.expect_error(format($$select public.record_audit_event(%L, 'member.removed')$$, (select a from t_ids)),
  'Owner cannot write non-website audit event names');

-- Platform admin with a verified authenticator app needs aal2.
select nx_test.as_postgres();
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-00000000000a', 'verified');
select nx_test.as_user('00000000-0000-0000-0000-00000000000a');
select nx_test.expect_error($$select public.admin_create_tenant('MFA Co', 'mfa-co')$$,
  'Admin with MFA set up but signed in at aal1 has no admin powers');
select nx_test.expect_count('select * from public.tenants', 0, 'Admin at aal1 sees no businesses');
select nx_test.as_postgres();
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000a', 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.admin_create_tenant('MFA Co', 'mfa-co');
select nx_test.as_postgres();

select 'ALL TENANT ISOLATION CHECKS PASSED' as result;
rollback;
