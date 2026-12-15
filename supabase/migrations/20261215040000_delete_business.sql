-- Delete a business for good (Nexora platform admins only, with two-step sign-in).
-- The caller types the business's address (slug) to confirm. Everything the business owns
-- goes with it through the existing cascades: team memberships, invitations, websites,
-- contacts, leads, bookings, texts, automations, AI data and marketing data. People keep
-- their Nexora sign-in; they only lose access to this business. The audit log keeps its
-- rows (tenant link set to null) plus one "business.deleted" entry naming what was removed.
--
-- Returns the website slugs and domains so the app can drop cached pages, release the
-- domains in Vercel and delete the business's uploaded images from storage.

create function public.admin_delete_tenant(p_tenant uuid, p_confirm text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tenants; v_sites jsonb; v_hosts text[]; v_counts jsonb; tbl text;
begin
  if not app.is_platform_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into t from public.tenants where id = p_tenant for update;
  if not found then raise exception 'business not found' using errcode = 'P0002'; end if;
  if lower(btrim(coalesce(p_confirm, ''))) <> t.slug then
    raise exception 'confirmation does not match the business address' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'slug', slug)), '[]') into v_sites from public.sites where tenant_id = t.id;
  select coalesce(array_agg(hostname order by hostname), '{}') into v_hosts from public.domains where tenant_id = t.id;
  v_counts := jsonb_build_object(
    'members', (select count(*) from public.tenant_members where tenant_id = t.id),
    'sites', jsonb_array_length(v_sites),
    'contacts', (select count(*) from public.contacts where tenant_id = t.id),
    'leads', (select count(*) from public.leads where tenant_id = t.id),
    'appointments', (select count(*) from public.appointments where tenant_id = t.id));

  -- The AI credit ledger refuses updates, and the cascade would null its links first.
  delete from public.ai_credit_ledger where tenant_id = t.id;
  -- Tables whose delete triggers write to the audit log must go while the business row still
  -- exists (an audit row can't point at a deleted business). They may not exist everywhere.
  foreach tbl in array array['marketing_spend', 'marketing_campaigns', 'integration_connections'] loop
    if to_regclass('public.' || tbl) is not null then
      execute format('delete from public.%I where tenant_id = $1', tbl) using t.id;
    end if;
  end loop;

  perform app.audit('business.deleted', t.id, 'tenant', t.id::text,
    jsonb_build_object('name', t.name, 'slug', t.slug, 'status', t.status, 'hostnames', to_jsonb(v_hosts)) || v_counts);
  delete from public.tenants where id = t.id;

  return jsonb_build_object('id', t.id, 'name', t.name, 'slug', t.slug, 'sites', v_sites, 'hostnames', to_jsonb(v_hosts));
end $$;

revoke all on function public.admin_delete_tenant(uuid, text) from public, anon;
grant execute on function public.admin_delete_tenant(uuid, text) to authenticated, service_role;
