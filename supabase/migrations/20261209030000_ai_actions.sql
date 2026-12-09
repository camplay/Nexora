-- AI phase C: actions, approvals and autonomy.
--
-- AI never writes business data itself. It proposes actions (ai_actions). What happens next
-- depends on the business's autonomy mode for that kind of action:
--   off         AI never proposes it
--   advisory    shown as a suggestion; a person does it (or presses "Do it")
--   approval    prepared in full; a person with the right role approves or rejects it
--   autonomous  done right away, within daily limits
-- The effective mode is the lowest of the business's setting for that action, the
-- business-wide ceiling (ai_settings.autonomy_ceiling) and Nexora's ceiling for the action
-- (ai_action_types.max_mode). Autonomy granted by someone who is no longer an owner or admin
-- falls back to approval.
--
-- Running an action is claim (approved -> executing, with every check repeated), then the
-- app calls the existing service, then finish (succeeded/failed), which also writes an "AI"
-- entry on the contact's timeline.

-- New timeline entry type for things AI did. (Used only inside functions, so it is safe to
-- add in the same script.)
alter type public.activity_type add value if not exists 'ai';

-- ---------------------------------------------------------------- modes
create function app.ai_mode_rank(m text) returns integer
language sql immutable set search_path = '' as $$
  select case m when 'off' then 0 when 'advisory' then 1 when 'approval' then 2 when 'autonomous' then 3 end
$$;

create function app.ai_mode_least(a text, b text) returns text
language sql immutable set search_path = '' as $$
  select case when app.ai_mode_rank(a) <= app.ai_mode_rank(b) then a else b end
$$;

-- The business-wide ceiling. Advisory until an owner raises it (decision 9).
alter table public.ai_settings
  add column autonomy_ceiling text not null default 'advisory'
    check (autonomy_ceiling in ('off', 'advisory', 'approval', 'autonomous'));

-- ---------------------------------------------------------------- action types (Nexora's list)
create table public.ai_action_types (
  key text primary key check (key ~ '^[a-z][a-z_]*\.[a-z][a-z_]*$'),
  label text not null check (char_length(label) between 1 and 80),
  -- How the settings page describes the autonomous version, in plain words.
  sentence text not null check (char_length(sentence) between 1 and 300),
  risk text not null check (risk in ('low', 'medium', 'high')),
  -- Nexora's ceiling: no business can set a higher mode.
  max_mode text not null check (max_mode in ('off', 'advisory', 'approval', 'autonomous')),
  default_mode text not null check (default_mode in ('off', 'advisory', 'approval', 'autonomous')),
  -- Lowest role that may approve. Null: approval isn't needed (it changes nothing by itself).
  approver_role public.member_role,
  -- False until the module behind it exists. Such actions can only be suggestions.
  available boolean not null default true,
  default_daily_limit integer not null default 50 check (default_daily_limit between 1 and 10000),
  position integer not null default 0,
  check (app.ai_mode_rank(default_mode) <= app.ai_mode_rank(max_mode))
);

insert into public.ai_action_types (key, label, sentence, risk, max_mode, default_mode, approver_role, available, default_daily_limit, position) values
  ('reply.draft', 'Draft a reply', 'AI may write reply drafts for you to review. Drafts are never sent by themselves.', 'low', 'autonomous', 'autonomous', null, true, 200, 10),
  ('task.create', 'Create a task', 'AI may add follow-up tasks to your list.', 'low', 'autonomous', 'approval', 'staff', true, 50, 20),
  ('lead.create', 'Create a lead', 'AI may open a new lead for a customer.', 'low', 'autonomous', 'approval', 'staff', true, 50, 30),
  ('contact.note', 'Add a note to a contact', 'AI may add notes to a customer''s timeline.', 'low', 'autonomous', 'approval', 'staff', true, 100, 40),
  ('contact.tag', 'Tag a contact', 'AI may add tags to customers.', 'low', 'autonomous', 'approval', 'staff', true, 100, 50),
  ('contact.update', 'Update contact details', 'AI may correct a customer''s name, email, phone or address.', 'medium', 'approval', 'approval', 'staff', true, 50, 60),
  ('lead.move', 'Move a lead to another stage', 'AI may move leads along your pipeline.', 'medium', 'approval', 'approval', 'staff', true, 50, 70),
  ('sms.send', 'Send a text', 'AI may text customers back in a conversation they started, up to 3 times a day per customer.', 'high', 'autonomous', 'approval', 'staff', true, 100, 80),
  ('email.send', 'Send an email', 'AI may reply to customer emails in an existing thread.', 'high', 'autonomous', 'approval', 'staff', false, 50, 90),
  ('appointment.book', 'Book an appointment', 'AI may book a free time the customer picked.', 'medium', 'autonomous', 'approval', 'staff', false, 50, 100),
  ('site.edit_draft', 'Change website draft content', 'AI may change text in your website draft. Publishing stays with you.', 'medium', 'approval', 'approval', 'admin', false, 20, 110),
  ('site.publish', 'Publish website changes', 'AI may suggest publishing. A person always publishes.', 'high', 'advisory', 'advisory', null, false, 5, 120),
  ('campaign.launch', 'Launch a marketing campaign', 'AI may prepare campaigns for an admin to launch.', 'high', 'approval', 'approval', 'admin', false, 5, 130);

-- ---------------------------------------------------------------- per-business settings
create table public.ai_action_policies (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  action_type text not null references public.ai_action_types (key) on delete cascade,
  mode text not null check (mode in ('off', 'advisory', 'approval', 'autonomous')),
  -- Most autonomous runs of this action per day. Null: the action's default.
  daily_limit integer check (daily_limit between 1 and 10000),
  -- Who granted autonomy. If they stop being an owner or admin, it falls back to approval.
  granted_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, action_type)
);
create index ai_action_policies_granted_by_idx on public.ai_action_policies (granted_by);
create index ai_action_policies_updated_by_idx on public.ai_action_policies (updated_by);
create index ai_action_policies_type_idx on public.ai_action_policies (action_type);

-- ---------------------------------------------------------------- proposals and outcomes
create table public.ai_actions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  action_type text not null references public.ai_action_types (key),
  params jsonb not null check (jsonb_typeof(params) = 'object' and pg_column_size(params) <= 20000),
  -- What the approver changed before approving (replaces params when it runs).
  edited_params jsonb check (edited_params is null or (jsonb_typeof(edited_params) = 'object' and pg_column_size(edited_params) <= 20000)),
  summary text not null check (char_length(summary) between 1 and 500),
  contact_id uuid,
  lead_id uuid,
  proposed_by text not null check (proposed_by in ('user', 'system')),
  proposed_by_user uuid references public.profiles (id) on delete set null,
  trigger_type text check (char_length(trigger_type) <= 40),
  trigger_id text check (char_length(trigger_id) <= 200),
  usage_id uuid references public.ai_usage (id) on delete set null,
  -- The mode in force when it was proposed.
  mode text not null check (mode in ('advisory', 'approval', 'autonomous')),
  status text not null check (status in ('proposed', 'approved', 'rejected', 'expired', 'executing', 'succeeded', 'failed', 'cancelled')),
  expires_at timestamptz,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  rejected_by uuid references public.profiles (id) on delete set null,
  rejected_reason text check (char_length(rejected_reason) <= 500),
  executed_by uuid references public.profiles (id) on delete set null,
  executed_at timestamptz,
  finished_at timestamptz,
  result jsonb check (result is null or pg_column_size(result) <= 20000),
  error text check (char_length(error) <= 500),
  idempotency_key text check (char_length(idempotency_key) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key),
  foreign key (contact_id, tenant_id) references public.contacts (id, tenant_id) on delete set null (contact_id),
  foreign key (lead_id, tenant_id) references public.leads (id, tenant_id) on delete set null (lead_id)
);
create index ai_actions_tenant_status_idx on public.ai_actions (tenant_id, status, created_at desc);
create index ai_actions_tenant_recent_idx on public.ai_actions (tenant_id, created_at desc);
create index ai_actions_type_idx on public.ai_actions (action_type);
create index ai_actions_contact_idx on public.ai_actions (contact_id);
create index ai_actions_lead_idx on public.ai_actions (lead_id);
create index ai_actions_usage_idx on public.ai_actions (usage_id);
create index ai_actions_proposed_by_user_idx on public.ai_actions (proposed_by_user);
create index ai_actions_approved_by_idx on public.ai_actions (approved_by);
create index ai_actions_rejected_by_idx on public.ai_actions (rejected_by);
create index ai_actions_executed_by_idx on public.ai_actions (executed_by);
create index ai_actions_open_expiry_idx on public.ai_actions (expires_at) where status in ('proposed', 'approved', 'executing');

-- ---------------------------------------------------------------- access
alter table public.ai_action_types enable row level security;
alter table public.ai_action_types force row level security;
alter table public.ai_action_policies enable row level security;
alter table public.ai_action_policies force row level security;
alter table public.ai_actions enable row level security;
alter table public.ai_actions force row level security;

revoke all on public.ai_action_types, public.ai_action_policies, public.ai_actions from anon, authenticated;
grant select on public.ai_action_types, public.ai_action_policies, public.ai_actions to authenticated;

create policy ai_action_types_select on public.ai_action_types for select to authenticated using (true);
create policy ai_action_policies_select on public.ai_action_policies for select to authenticated using (app.can_read(tenant_id));
-- Viewers can't act, so they don't see the action queue.
create policy ai_actions_select on public.ai_actions for select to authenticated
  using ((select app.is_platform_admin()) or app.has_tenant_role(tenant_id, 'staff'));

-- ---------------------------------------------------------------- helpers
-- Does this person (not necessarily the caller) hold at least this role in the business?
create function app.ai_user_has_role(p_tenant uuid, p_user uuid, p_role public.member_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and (
    exists (select 1 from public.tenant_members m
            where m.tenant_id = p_tenant and m.user_id = p_user and app.role_rank(m.role) >= app.role_rank(p_role))
    or exists (select 1 from public.profiles p where p.id = p_user and p.is_platform_admin))
$$;

-- Why AI can't act for this business right now, or null if it can.
create function app.ai_blocked_reason(p_tenant uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when coalesce((select (value #>> '{}')::boolean from public.platform_flags where key = 'ai_enabled'), true) = false then 'ai_off_platform'
    when coalesce((select platform_disabled from public.ai_settings where tenant_id = p_tenant), false) then 'ai_off_platform'
    when coalesce((select status::text from public.tenants where id = p_tenant), 'missing') <> 'active' then 'business_inactive'
    when not coalesce((select enabled from public.ai_settings where tenant_id = p_tenant), true) then 'ai_off'
    else null end
$$;

-- The mode that applies now for one action type in one business.
create function app.ai_action_mode(p_tenant uuid, p_type text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare t public.ai_action_types; p public.ai_action_policies; ceiling text; m text;
begin
  select * into t from public.ai_action_types where key = p_type;
  if not found then return 'off'; end if;
  select * into p from public.ai_action_policies where tenant_id = p_tenant and action_type = p_type;
  select coalesce(autonomy_ceiling, 'advisory') into ceiling from public.ai_settings where tenant_id = p_tenant;
  m := coalesce(p.mode, t.default_mode);
  -- Autonomy set by a business must be backed by a current owner or admin.
  if m = 'autonomous' and p.mode is not null and not app.ai_user_has_role(p_tenant, p.granted_by, 'admin') then
    m := 'approval';
  end if;
  m := app.ai_mode_least(m, coalesce(ceiling, 'advisory'));
  m := app.ai_mode_least(m, t.max_mode);
  if not t.available then m := app.ai_mode_least(m, 'advisory'); end if;
  return m;
end $$;

-- Today's autonomous runs of one action type (for its daily limit).
create function app.ai_autonomous_today(p_tenant uuid, p_type text) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.ai_actions
  where tenant_id = p_tenant and action_type = p_type and mode = 'autonomous' and created_at > now() - interval '1 day'
$$;

-- ---------------------------------------------------------------- what members see
-- Every action type with the business's setting and the mode that applies now.
create function public.ai_action_modes(p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_read(p_tenant) then raise exception 'not authorized' using errcode = '42501'; end if;
  return jsonb_build_object(
    'ceiling', coalesce((select autonomy_ceiling from public.ai_settings where tenant_id = p_tenant), 'advisory'),
    'types', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', t.key, 'label', t.label, 'sentence', t.sentence, 'risk', t.risk, 'max_mode', t.max_mode,
        'default_mode', t.default_mode, 'approver_role', t.approver_role, 'available', t.available,
        'mode', coalesce(p.mode, t.default_mode),
        'effective_mode', app.ai_action_mode(p_tenant, t.key),
        'daily_limit', coalesce(p.daily_limit, t.default_daily_limit),
        'granted_by', p.granted_by,
        'granted_by_name', (select coalesce(nullif(pr.full_name, ''), pr.email) from public.profiles pr where pr.id = p.granted_by),
        'used_today', app.ai_autonomous_today(p_tenant, t.key)) order by t.position)
      from public.ai_action_types t
      left join public.ai_action_policies p on p.tenant_id = p_tenant and p.action_type = t.key), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- settings
-- Owners and admins set a mode per action. Only an owner or admin can grant autonomy, and
-- the grant is recorded against them.
create function public.ai_set_action_policy(p_tenant uuid, p_type text, p_mode text, p_daily_limit integer default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare t public.ai_action_types;
begin
  if not app.can_write(p_tenant, 'admin') then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into t from public.ai_action_types where key = p_type;
  if not found then raise exception 'unknown action' using errcode = '22023'; end if;
  if app.ai_mode_rank(p_mode) is null then raise exception 'invalid mode' using errcode = '22023'; end if;
  if app.ai_mode_rank(p_mode) > app.ai_mode_rank(t.max_mode) then
    raise exception 'mode not allowed for this action' using errcode = '22023';
  end if;
  if not t.available and app.ai_mode_rank(p_mode) > app.ai_mode_rank('advisory') then
    raise exception 'action not available yet' using errcode = '22023';
  end if;
  if p_daily_limit is not null and (p_daily_limit < 1 or p_daily_limit > 10000) then
    raise exception 'invalid daily limit' using errcode = '22023';
  end if;
  insert into public.ai_action_policies (tenant_id, action_type, mode, daily_limit, granted_by, updated_by, updated_at)
  values (p_tenant, p_type, p_mode, p_daily_limit, case when p_mode = 'autonomous' then auth.uid() end, auth.uid(), now())
  on conflict (tenant_id, action_type) do update set
    mode = excluded.mode,
    daily_limit = excluded.daily_limit,
    -- Keep the original grant when autonomy stays on; record a new one when it is turned on.
    granted_by = case when excluded.mode <> 'autonomous' then null
                      when public.ai_action_policies.mode = 'autonomous' and public.ai_action_policies.granted_by is not null
                        then public.ai_action_policies.granted_by
                      else excluded.granted_by end,
    updated_by = excluded.updated_by,
    updated_at = now();
  perform app.audit('ai.policy_changed', p_tenant, 'ai_action_policy', p_type,
    jsonb_build_object('mode', p_mode, 'daily_limit', p_daily_limit));
end $$;

-- Raising the business-wide ceiling needs an owner; owners and admins can lower it.
create function public.ai_set_autonomy_ceiling(p_tenant uuid, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare cur text;
begin
  if app.ai_mode_rank(p_mode) is null then raise exception 'invalid mode' using errcode = '22023'; end if;
  insert into public.ai_settings (tenant_id) values (p_tenant) on conflict do nothing;
  select autonomy_ceiling into cur from public.ai_settings where tenant_id = p_tenant;
  if not app.can_write(p_tenant, case when app.ai_mode_rank(p_mode) > app.ai_mode_rank(cur) then 'owner' else 'admin' end::public.member_role) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.ai_settings set autonomy_ceiling = p_mode, updated_at = now() where tenant_id = p_tenant;
  perform app.audit('ai.ceiling_changed', p_tenant, 'ai_settings', p_tenant::text, jsonb_build_object('from', cur, 'to', p_mode));
end $$;

-- ---------------------------------------------------------------- propose
-- Records an action AI proposed. Signed-in staff and up (an AI request they started) or the
-- service role (background AI). Returns {id, mode, status}; mode "off" means nothing was
-- recorded. Autonomous proposals come back "approved" for the app to run straight away.
-- p_force_approval: the app's own checks (for example on an outgoing text) failed, so a
-- person must look at it even if the action is autonomous.
create function public.ai_propose_action(
  p_tenant uuid,
  p_type text,
  p_params jsonb,
  p_summary text,
  p_contact uuid default null,
  p_lead uuid default null,
  p_usage uuid default null,
  p_trigger_type text default null,
  p_trigger_id text default null,
  p_idempotency_key text default null,
  p_force_approval boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.ai_action_types;
  me uuid := auth.uid();
  who text;
  m text;
  lim integer;
  st text;
  existing public.ai_actions;
  new_id uuid;
begin
  if me is not null then
    if not app.can_write(p_tenant, 'staff') then raise exception 'not authorized' using errcode = '42501'; end if;
    who := 'user';
  elsif app.is_service_role() then
    who := 'system';
  else
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into t from public.ai_action_types where key = p_type;
  if not found then raise exception 'unknown action' using errcode = '22023'; end if;
  if p_params is null or jsonb_typeof(p_params) <> 'object' then raise exception 'invalid params' using errcode = '22023'; end if;
  if p_usage is not null and not exists (select 1 from public.ai_usage where id = p_usage and tenant_id = p_tenant) then
    raise exception 'unknown AI request' using errcode = '22023';
  end if;
  if p_contact is not null and not exists (select 1 from public.contacts where id = p_contact and tenant_id = p_tenant) then
    raise exception 'unknown contact' using errcode = '22023';
  end if;
  if p_lead is not null and not exists (select 1 from public.leads where id = p_lead and tenant_id = p_tenant) then
    raise exception 'unknown lead' using errcode = '22023';
  end if;
  if p_idempotency_key is not null then
    select * into existing from public.ai_actions where tenant_id = p_tenant and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('id', existing.id, 'mode', existing.mode, 'status', existing.status, 'duplicate', true);
    end if;
  end if;

  if app.ai_blocked_reason(p_tenant) is not null then
    return jsonb_build_object('id', null, 'mode', 'off', 'status', null, 'reason', app.ai_blocked_reason(p_tenant));
  end if;
  m := app.ai_action_mode(p_tenant, p_type);
  if m = 'off' then return jsonb_build_object('id', null, 'mode', 'off', 'status', null); end if;
  if m = 'autonomous' then
    lim := coalesce((select daily_limit from public.ai_action_policies where tenant_id = p_tenant and action_type = p_type),
                    t.default_daily_limit);
    if p_force_approval or app.ai_autonomous_today(p_tenant, p_type) >= lim then m := 'approval'; end if;
  end if;
  st := case when m = 'autonomous' then 'approved' else 'proposed' end;

  insert into public.ai_actions (tenant_id, action_type, params, summary, contact_id, lead_id, proposed_by, proposed_by_user,
    trigger_type, trigger_id, usage_id, mode, status, expires_at, approved_at, idempotency_key)
  values (p_tenant, p_type, p_params, left(trim(p_summary), 500), p_contact, p_lead, who, me,
    p_trigger_type, p_trigger_id, p_usage, m, st,
    case m when 'advisory' then now() + interval '14 days' when 'approval' then now() + interval '72 hours'
           else now() + interval '15 minutes' end,
    case when st = 'approved' then now() end, p_idempotency_key)
  returning id into new_id;
  return jsonb_build_object('id', new_id, 'mode', m, 'status', st);
end $$;

-- ---------------------------------------------------------------- decide
-- A person approves (optionally with edited details) or rejects a proposal. Approving needs
-- the action's approver role and AI switched on; rejecting needs staff.
create function public.ai_decide_action(p_action uuid, p_approve boolean, p_edited_params jsonb default null,
  p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.ai_actions; t public.ai_action_types; blocked text;
begin
  select * into a from public.ai_actions where id = p_action for update;
  if not found or not app.can_write(a.tenant_id, 'staff') then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into t from public.ai_action_types where key = a.action_type;
  if a.status <> 'proposed' then raise exception 'already decided' using errcode = '55000'; end if;
  if a.expires_at is not null and a.expires_at <= now() then
    update public.ai_actions set status = 'expired', updated_at = now() where id = a.id;
    return jsonb_build_object('status', 'expired');
  end if;

  if not p_approve then
    update public.ai_actions set status = 'rejected', rejected_by = auth.uid(), rejected_reason = left(nullif(trim(p_reason), ''), 500),
      updated_at = now() where id = a.id;
    perform app.audit('ai.action_rejected', a.tenant_id, 'ai_action', a.id::text, jsonb_build_object('type', a.action_type));
    return jsonb_build_object('status', 'rejected');
  end if;

  if not t.available then raise exception 'action not available yet' using errcode = '55000'; end if;
  if not app.can_write(a.tenant_id, coalesce(t.approver_role, 'staff')) then raise exception 'not authorized' using errcode = '42501'; end if;
  blocked := app.ai_blocked_reason(a.tenant_id);
  if blocked is not null then raise exception 'AI is off (%)', blocked using errcode = '55000'; end if;
  if app.ai_action_mode(a.tenant_id, a.action_type) = 'off' then raise exception 'action is switched off' using errcode = '55000'; end if;
  if p_edited_params is not null and jsonb_typeof(p_edited_params) <> 'object' then raise exception 'invalid params' using errcode = '22023'; end if;

  update public.ai_actions set status = 'approved', approved_by = auth.uid(), approved_at = now(),
    edited_params = p_edited_params, expires_at = now() + interval '72 hours', updated_at = now()
  where id = a.id;
  perform app.audit('ai.action_approved', a.tenant_id, 'ai_action', a.id::text,
    jsonb_build_object('type', a.action_type, 'edited', p_edited_params is not null));
  return jsonb_build_object('status', 'approved');
end $$;

-- ---------------------------------------------------------------- run
-- Claims an approved action for running (approved -> executing), after checking everything
-- again: AI switches, business status, the current mode, and that the approver still holds
-- the role. The approver runs their own approvals; autonomous actions run with the service
-- role. Returns {ok: true, action} or {ok: false, reason}.
create function public.ai_claim_action(p_action uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.ai_actions; t public.ai_action_types; blocked text; m text;
begin
  select * into a from public.ai_actions where id = p_action for update;
  if not found then raise exception 'not authorized' using errcode = '42501'; end if;
  if a.approved_by is not null then
    if not (app.is_service_role() or a.approved_by = auth.uid()) then raise exception 'not authorized' using errcode = '42501'; end if;
  elsif not app.is_service_role() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if a.status <> 'approved' then return jsonb_build_object('ok', false, 'reason', 'not_approved', 'status', a.status); end if;
  select * into t from public.ai_action_types where key = a.action_type;

  blocked := app.ai_blocked_reason(a.tenant_id);
  if blocked is not null then return jsonb_build_object('ok', false, 'reason', blocked); end if;
  if not t.available then return jsonb_build_object('ok', false, 'reason', 'not_available'); end if;
  m := app.ai_action_mode(a.tenant_id, a.action_type);
  if m = 'off' then return jsonb_build_object('ok', false, 'reason', 'action_off'); end if;
  if a.approved_by is null then
    -- Autonomous: still allowed to act without a person? If not, a person must approve it.
    if m <> 'autonomous' then
      update public.ai_actions set status = 'proposed', mode = 'approval', approved_at = null,
        expires_at = now() + interval '72 hours', updated_at = now() where id = a.id;
      return jsonb_build_object('ok', false, 'reason', 'needs_approval');
    end if;
  elsif not app.ai_user_has_role(a.tenant_id, a.approved_by, coalesce(t.approver_role, 'staff')) then
    return jsonb_build_object('ok', false, 'reason', 'approver_lost_role');
  end if;

  update public.ai_actions set status = 'executing', executed_by = a.approved_by, executed_at = now(), updated_at = now()
  where id = a.id;
  return jsonb_build_object('ok', true, 'action', jsonb_build_object(
    'id', a.id, 'tenant_id', a.tenant_id, 'action_type', a.action_type,
    'params', coalesce(a.edited_params, a.params), 'summary', a.summary,
    'contact_id', a.contact_id, 'lead_id', a.lead_id, 'approved_by', a.approved_by,
    'autonomous', a.approved_by is null));
end $$;

-- Records how it went. On success, the contact's timeline gets an "AI" entry saying what
-- was done and who approved it (p_result.activity_body replaces the summary there).
create function public.ai_finish_action(p_action uuid, p_ok boolean, p_result jsonb default null, p_error text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare a public.ai_actions; approver text; contact uuid;
begin
  select * into a from public.ai_actions where id = p_action for update;
  if not found then raise exception 'not authorized' using errcode = '42501'; end if;
  if not (app.is_service_role() or (a.executed_by is not null and a.executed_by = auth.uid())) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if a.status <> 'executing' then raise exception 'not running' using errcode = '55000'; end if;
  update public.ai_actions set status = case when p_ok then 'succeeded' else 'failed' end, finished_at = now(),
    result = p_result, error = case when p_ok then null else left(coalesce(nullif(trim(p_error), ''), 'failed'), 500) end,
    updated_at = now()
  where id = a.id;

  contact := coalesce(a.contact_id, (p_result ->> 'contact_id')::uuid);
  if p_ok and contact is not null and exists (select 1 from public.contacts where id = contact and tenant_id = a.tenant_id) then
    select coalesce(nullif(full_name, ''), email) into approver from public.profiles where id = a.approved_by;
    insert into public.activities (tenant_id, contact_id, lead_id, type, body, meta, actor_id)
    values (a.tenant_id, contact,
      case when exists (select 1 from public.leads where id = coalesce(a.lead_id, (p_result ->> 'lead_id')::uuid) and tenant_id = a.tenant_id)
           then coalesce(a.lead_id, (p_result ->> 'lead_id')::uuid) end,
      'ai', left(coalesce(nullif(p_result ->> 'activity_body', ''), a.summary), 5000),
      jsonb_build_object('ai_action_id', a.id, 'action_type', a.action_type, 'approved_by_name', approver,
        'autonomous', a.approved_by is null),
      a.approved_by);
  end if;
end $$;

-- ---------------------------------------------------------------- nightly upkeep
-- Same as before, plus: proposals past their expiry expire, approvals nobody ran within 72
-- hours expire, and actions stuck "executing" for 15 minutes are marked failed.
create or replace function public.ai_maintenance() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; l record; w public.ai_wallets; spare bigint; n bigint; stale integer; expired bigint := 0;
  actions_expired integer; actions_stuck integer;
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

  return jsonb_build_object('stale_closed', stale, 'units_expired', expired,
    'actions_expired', actions_expired, 'actions_interrupted', actions_stuck);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function app.ai_mode_rank(text), app.ai_mode_least(text, text),
  app.ai_user_has_role(uuid, uuid, public.member_role), app.ai_blocked_reason(uuid), app.ai_action_mode(uuid, text),
  app.ai_autonomous_today(uuid, text) from public;
-- The ceiling check on ai_action_types uses ai_mode_rank, so readers need it.
grant execute on function app.ai_mode_rank(text), app.ai_mode_least(text, text) to authenticated, service_role;

revoke all on function
  public.ai_action_modes(uuid),
  public.ai_set_action_policy(uuid, text, text, integer),
  public.ai_set_autonomy_ceiling(uuid, text),
  public.ai_propose_action(uuid, text, jsonb, text, uuid, uuid, uuid, text, text, text, boolean),
  public.ai_decide_action(uuid, boolean, jsonb, text),
  public.ai_claim_action(uuid),
  public.ai_finish_action(uuid, boolean, jsonb, text)
from public, anon;
grant execute on function
  public.ai_action_modes(uuid),
  public.ai_set_action_policy(uuid, text, text, integer),
  public.ai_set_autonomy_ceiling(uuid, text),
  public.ai_propose_action(uuid, text, jsonb, text, uuid, uuid, uuid, text, text, text, boolean),
  public.ai_decide_action(uuid, boolean, jsonb, text),
  public.ai_claim_action(uuid),
  public.ai_finish_action(uuid, boolean, jsonb, text)
to authenticated, service_role;
