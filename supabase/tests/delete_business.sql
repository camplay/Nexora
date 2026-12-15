-- Delete-business tests: platform admins only (with two-step), the typed confirmation,
-- everything of the business goes, other businesses and people's accounts stay.
-- Runs in one transaction and ROLLS BACK.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/delete_business.sql

begin;

create schema nx_delb;

create function nx_delb.as_user(u uuid, aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', aal)::text, true);
  execute 'set local role authenticated';
end $$;

create function nx_delb.expect_error(sql text, label text, pattern text default null) returns void language plpgsql as $$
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

create function nx_delb.expect(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', label; end if;
end $$;

grant usage on schema nx_delb to authenticated, anon, service_role;
grant execute on all functions in schema nx_delb to authenticated, anon, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@nexora.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@nexora.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner-b@nexora.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-00000000000a', 'verified');

select nx_delb.as_user('00000000-0000-0000-0000-00000000000a');
create temp table b_ids as
  select (public.admin_create_tenant('Acme Lawn', 'acme-lawn')).id as a,
         (public.admin_create_tenant('Bright Detail', 'bright-detail')).id as b;
grant select on b_ids to authenticated, anon, service_role;
select public.create_invitation((select a from b_ids), 'owner-a@nexora.test', 'owner', repeat('a', 64));
select public.create_invitation((select b from b_ids), 'owner-b@nexora.test', 'owner', repeat('b', 64));
select public.ai_admin_adjust((select a from b_ids), 500, 'Test credits');
select nx_delb.as_user('00000000-0000-0000-0000-0000000000a1'); select public.accept_invitation(repeat('a', 64));
select nx_delb.as_user('00000000-0000-0000-0000-0000000000b1'); select public.accept_invitation(repeat('b', 64));

select nx_delb.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.sites (tenant_id, name, slug) values ((select a from b_ids), 'Acme Site', 'acme-site');
insert into public.pages (tenant_id, site_id, path, title) select (select a from b_ids), id, '', 'Home' from public.sites where slug = 'acme-site';
select public.publish_site((select id from public.sites where slug = 'acme-site'));
insert into public.contacts (tenant_id, name, phone) values ((select a from b_ids), 'Pat Lee', '+12085550101');
insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title)
  select (select a from b_ids), c.id, p.id, s.id, 'Spring cleanup'
  from public.contacts c, public.pipelines p join public.pipeline_stages s on s.pipeline_id = p.id
  where c.name = 'Pat Lee' and p.tenant_id = (select a from b_ids) and p.is_default and s.kind = 'open' limit 1;
reset role;
insert into public.domains (tenant_id, site_id, hostname) select (select a from b_ids), id, 'www.acme-lawn.test' from public.sites where slug = 'acme-site';
select nx_delb.expect((select count(*) > 0 from public.ai_credit_ledger where tenant_id = (select a from b_ids)), 'Fixture: business A has credit ledger rows');

-- Who may delete --------------------------------------------------------------------------
select nx_delb.as_user('00000000-0000-0000-0000-0000000000a1');
select nx_delb.expect_error(format($$select public.admin_delete_tenant(%L, 'acme-lawn')$$, (select a from b_ids)), 'Business owners cannot delete their business', 'not authorized');
select nx_delb.as_user('00000000-0000-0000-0000-00000000000a', 'aal1');
select nx_delb.expect_error(format($$select public.admin_delete_tenant(%L, 'acme-lawn')$$, (select a from b_ids)), 'Platform admins need two-step sign-in', 'not authorized');
reset role;
set local role anon;
select nx_delb.expect_error(format($$select public.admin_delete_tenant(%L, 'acme-lawn')$$, (select a from b_ids)), 'Visitors cannot delete businesses');
reset role;
select nx_delb.as_user('00000000-0000-0000-0000-00000000000a');
select nx_delb.expect_error(format($$select public.admin_delete_tenant(%L, 'Acme Lawn')$$, (select a from b_ids)), 'The name instead of the address is refused', 'confirmation');
select nx_delb.expect_error('delete from public.tenants', 'Businesses cannot be deleted directly');
reset role;
select nx_delb.expect((select count(*) = 2 from public.tenants where id in ((select a from b_ids), (select b from b_ids))), 'Nothing deleted so far');

-- Admin deletes ---------------------------------------------------------------------------
select nx_delb.as_user('00000000-0000-0000-0000-00000000000a');
create temp table b_result as select public.admin_delete_tenant((select a from b_ids), ' Acme-Lawn ') as r;
reset role;
select nx_delb.expect((select r ->> 'slug' = 'acme-lawn' and r -> 'hostnames' = '["www.acme-lawn.test"]'::jsonb and r #>> '{sites,0,slug}' = 'acme-site' from b_result),
  'Returns the sites and domains to clean up');
select nx_delb.expect((select not exists (select 1 from public.tenants where id = (select a from b_ids))), 'The business is gone');
select nx_delb.expect((select not exists (select 1 from public.sites where tenant_id = (select a from b_ids))), 'Its websites are gone');
select nx_delb.expect((select not exists (select 1 from public.contacts where tenant_id = (select a from b_ids))), 'Its contacts are gone');
select nx_delb.expect((select not exists (select 1 from public.leads where tenant_id = (select a from b_ids))), 'Its leads are gone');
select nx_delb.expect((select not exists (select 1 from public.tenant_members where tenant_id = (select a from b_ids))), 'Its team memberships are gone');
select nx_delb.expect((select not exists (select 1 from public.ai_credit_ledger where tenant_id = (select a from b_ids))), 'Its AI credit records are gone');
select nx_delb.expect((select exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000a1')), 'The owner keeps their Nexora account');
select nx_delb.expect((select exists (select 1 from public.audit_log where action = 'business.deleted' and metadata ->> 'slug' = 'acme-lawn' and (metadata ->> 'contacts')::int = 1)),
  'The deletion is audited with what was removed');
select nx_delb.expect((select exists (select 1 from public.tenants where id = (select b from b_ids)))
  and (select exists (select 1 from public.tenant_members where tenant_id = (select b from b_ids))), 'Other businesses are untouched');

select 'ALL DELETE BUSINESS CHECKS PASSED' as result;
rollback;
