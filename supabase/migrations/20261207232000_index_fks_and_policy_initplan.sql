-- Performance fixes from the Supabase advisor: cover foreign keys with indexes, and call
-- auth.uid() once per query (not per row) in the profiles policies. Same access rules.
create index if not exists admin_impersonations_tenant_idx on public.admin_impersonations (tenant_id);
create index if not exists audit_log_actor_idx on public.audit_log (actor_id);
create index if not exists audit_log_impersonation_idx on public.audit_log (impersonation_id);
create index if not exists invitations_accepted_by_idx on public.invitations (accepted_by);
create index if not exists invitations_invited_by_idx on public.invitations (invited_by);
create index if not exists tenants_created_by_idx on public.tenants (created_by);

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or (select app.is_platform_admin())
  or exists (
    select 1 from public.tenant_members mine
    join public.tenant_members theirs on theirs.tenant_id = mine.tenant_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = profiles.id));

drop policy profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
