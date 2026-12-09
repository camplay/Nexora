-- AI phase D: the assistant, and AI that helps with leads and replies.
--
-- New AI features (all go through the credit gateway like every other):
--   assistant       chat that answers from the business's own data (anyone can ask)
--   sales_assist    lead summary and next step, on a lead (staff)
--   reply_draft     reply drafts in a text conversation (staff; can also run on its own
--                   when a customer texts, if the business switches that on)
--   lead_response   reads a new website lead and prepares a summary, a follow-up and a
--                   first reply (runs on its own, only if the business switches it on)
-- Background features are off until an owner or admin turns them on (ai_settings.background).
-- That switch is separate from ai_settings.features, so turning off the automatic run never
-- blocks someone pressing the button themselves.
--
-- Assistant chats are private to the person who wrote them and kept 180 days.

insert into public.ai_features (key, label, min_role, background_allowed, daily_limit) values
  ('assistant', 'AI assistant', 'viewer', false, 500),
  ('sales_assist', 'Lead next step', 'staff', false, 500),
  ('reply_draft', 'Reply drafts', 'staff', true, 1000),
  ('lead_response', 'New lead response', 'staff', true, 300);

-- ---------------------------------------------------------------- assistant chats
create table public.ai_threads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id)
);
create index ai_threads_owner_idx on public.ai_threads (tenant_id, user_id, updated_at desc);
create index ai_threads_user_idx on public.ai_threads (user_id);
create index ai_threads_updated_idx on public.ai_threads (updated_at);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  thread_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  body text not null check (char_length(body) between 1 and 20000),
  -- Links to records the answer mentions: [{"label": "...", "href": "/app/..."}].
  links jsonb not null default '[]'::jsonb check (jsonb_typeof(links) = 'array' and pg_column_size(links) <= 20000),
  -- Actions the answer proposed (ai_actions ids).
  action_ids uuid[] not null default '{}' check (cardinality(action_ids) <= 10),
  credit_units bigint not null default 0 check (credit_units >= 0),
  created_at timestamptz not null default now(),
  foreign key (thread_id, tenant_id) references public.ai_threads (id, tenant_id) on delete cascade
);
create index ai_messages_thread_idx on public.ai_messages (thread_id, created_at);
create index ai_messages_tenant_idx on public.ai_messages (tenant_id);

alter table public.ai_threads enable row level security;
alter table public.ai_threads force row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_messages force row level security;

revoke all on public.ai_threads, public.ai_messages from anon, authenticated;
grant select, delete on public.ai_threads to authenticated;
grant insert (id, tenant_id, title) on public.ai_threads to authenticated;
grant update (title, updated_at) on public.ai_threads to authenticated;
grant select on public.ai_messages to authenticated;
grant insert (tenant_id, thread_id, role, body, links, action_ids, credit_units) on public.ai_messages to authenticated;

-- Only the author sees, adds to or deletes a chat, and only while they are a member.
create policy ai_threads_select on public.ai_threads for select to authenticated
  using (user_id = (select auth.uid()) and app.has_tenant_role(tenant_id, 'viewer'));
create policy ai_threads_insert on public.ai_threads for insert to authenticated
  with check (user_id = (select auth.uid()) and app.has_tenant_role(tenant_id, 'viewer'));
create policy ai_threads_update on public.ai_threads for update to authenticated
  using (user_id = (select auth.uid()) and app.has_tenant_role(tenant_id, 'viewer'))
  with check (user_id = (select auth.uid()) and app.has_tenant_role(tenant_id, 'viewer'));
create policy ai_threads_delete on public.ai_threads for delete to authenticated
  using (user_id = (select auth.uid()) and app.has_tenant_role(tenant_id, 'viewer'));
create policy ai_messages_select on public.ai_messages for select to authenticated
  using (exists (select 1 from public.ai_threads t where t.id = ai_messages.thread_id and t.user_id = (select auth.uid()))
         and app.has_tenant_role(tenant_id, 'viewer'));
create policy ai_messages_insert on public.ai_messages for insert to authenticated
  with check (exists (select 1 from public.ai_threads t where t.id = ai_messages.thread_id and t.tenant_id = ai_messages.tenant_id and t.user_id = (select auth.uid()))
              and app.has_tenant_role(tenant_id, 'viewer'));

-- ---------------------------------------------------------------- feature switches
-- Owners and admins switch single AI features on or off. Background features stay off until
-- switched on here; interactive ones are on unless switched off.
alter table public.ai_settings add column background jsonb not null default '{}'::jsonb
  check (jsonb_typeof(background) = 'object' and pg_column_size(background) <= 2000);

-- Switches a feature's automatic (background) runs on or off for a business.
create function public.ai_set_background(p_tenant uuid, p_feature text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_write(p_tenant, 'admin') then raise exception 'not authorized' using errcode = '42501'; end if;
  if not exists (select 1 from public.ai_features where key = p_feature and background_allowed) then
    raise exception 'unknown AI feature' using errcode = '22023';
  end if;
  if p_enabled is null then raise exception 'invalid value' using errcode = '22023'; end if;
  insert into public.ai_settings (tenant_id) values (p_tenant) on conflict do nothing;
  update public.ai_settings set background = background || jsonb_build_object(p_feature, p_enabled), updated_at = now()
  where tenant_id = p_tenant;
  perform app.audit('ai.background_changed', p_tenant, 'ai_feature', p_feature, jsonb_build_object('enabled', p_enabled));
end $$;

revoke all on function public.ai_set_background(uuid, text, boolean) from public, anon;
grant execute on function public.ai_set_background(uuid, text, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------- nightly upkeep
-- Same as phase C, plus: chats untouched for 180 days are deleted.
create or replace function public.ai_maintenance() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; l record; w public.ai_wallets; spare bigint; n bigint; stale integer; expired bigint := 0;
  actions_expired integer; actions_stuck integer; chats_removed integer;
begin
  if not app.is_service_role() then raise exception 'not authorized' using errcode = '42501'; end if;
  stale := app.ai_expire_stale(null);
  for r in select distinct tenant_id from public.ai_credit_lots where units_left > 0 and expires_at <= now() loop
    w := app.ai_lock_wallet(r.tenant_id);
    spare := greatest(w.allowance_units + app.ai_lots_left(r.tenant_id)
      + (select coalesce(sum(units_left), 0) from public.ai_credit_lots
         where tenant_id = r.tenant_id and units_left > 0 and expires_at <= now()) - w.held_units, 0);
    for l in select id, units_left from public.ai_credit_lots
             where tenant_id = w.tenant_id and units_left > 0 and expires_at <= now() order by expires_at for update loop
      n := least(l.units_left, spare);
      exit when n <= 0;
      update public.ai_credit_lots set units_left = units_left - n where id = l.id;
      spare := spare - n;
      expired := expired + n;
      perform app.ai_ledger(w.tenant_id, 'lot_expire', -n, 'lot', l.id, null, null, 'expired');
    end loop;
  end loop;

  update public.ai_actions set status = 'expired', updated_at = now()
  where status in ('proposed', 'approved') and expires_at <= now();
  get diagnostics actions_expired = row_count;
  update public.ai_actions set status = 'failed', error = 'interrupted', finished_at = now(), updated_at = now()
  where status = 'executing' and executed_at < now() - interval '15 minutes';
  get diagnostics actions_stuck = row_count;
  -- Assistant chats are kept 180 days after their last message.
  delete from public.ai_threads where updated_at < now() - interval '180 days';
  get diagnostics chats_removed = row_count;

  return jsonb_build_object('stale_closed', stale, 'units_expired', expired,
    'actions_expired', actions_expired, 'actions_interrupted', actions_stuck, 'chats_removed', chats_removed);
end $$;

