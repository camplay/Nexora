-- Command Center milestone 4: proactive AI.
--
--   signal_dismissals   "Not today" on a "Needs a look" signal, per person, until the end of
--                       the business's day. The signals themselves are computed by the app
--                       from existing tables (no AI, no cost), so nothing else is stored.
--   appointment.book    AI may now book an appointment, always with a person's approval.
--   automation.draft    AI may draft an automation; it is saved switched off, and an owner or
--                       admin approves the draft before it is created.
--   briefing            a morning briefing written once a day by the nightly AI job, for
--                       businesses that switch it on (AI settings > Automatic AI). Saved in
--                       ai_reports as kind 'briefing', trigger 'daily'.

-- ---------------------------------------------------------------- signal dismissals
create table public.signal_dismissals (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  signal_key text not null check (signal_key ~ '^[a-z_]{3,40}:([0-9a-fA-F-]{36}|\d{4}-\d{2}-\d{2})$'),
  -- Hidden through this date (the business's local date).
  until date not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id, signal_key)
);
create index signal_dismissals_user_idx on public.signal_dismissals (user_id);

alter table public.signal_dismissals enable row level security;
alter table public.signal_dismissals force row level security;
revoke all on public.signal_dismissals from anon, authenticated;
grant select, insert, update, delete on public.signal_dismissals to authenticated;
-- Each person sees and changes only their own, in businesses they belong to.
create policy signal_dismissals_select on public.signal_dismissals for select to authenticated
  using (user_id = (select auth.uid()) and (select app.can_read(tenant_id)));
create policy signal_dismissals_insert on public.signal_dismissals for insert to authenticated
  with check (user_id = (select auth.uid()) and (select app.can_read(tenant_id)));
create policy signal_dismissals_update on public.signal_dismissals for update to authenticated
  using (user_id = (select auth.uid()) and (select app.can_read(tenant_id)))
  with check (user_id = (select auth.uid()) and (select app.can_read(tenant_id)));
create policy signal_dismissals_delete on public.signal_dismissals for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- new AI actions
-- Booking changes a customer's day, so it never runs without a person's OK.
update public.ai_action_types
set available = true, max_mode = 'approval', default_mode = 'approval',
    sentence = 'AI may line up an appointment for a customer. Someone on your team approves it before it is booked.'
where key = 'appointment.book';
update public.ai_action_policies set mode = 'approval', granted_by = null, updated_at = now()
where action_type = 'appointment.book' and mode = 'autonomous';

insert into public.ai_action_types (key, label, sentence, risk, max_mode, default_mode, approver_role, available, default_daily_limit, position)
values ('automation.draft', 'Draft an automation',
        'AI may draft an automation for you. An owner or admin approves it, and it is saved switched off until you turn it on.',
        'medium', 'approval', 'approval', 'admin', true, 10, 105)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- morning briefing
insert into public.ai_features (key, label, min_role, background_allowed, daily_limit)
values ('briefing', 'Morning briefing', 'admin', true, 2)
on conflict (key) do nothing;

alter table public.ai_reports drop constraint ai_reports_kind_check;
alter table public.ai_reports add constraint ai_reports_kind_check check (kind in ('insights', 'report', 'briefing'));
alter table public.ai_reports drop constraint ai_reports_trigger_check;
alter table public.ai_reports add constraint ai_reports_trigger_check check (trigger in ('user', 'weekly', 'daily'));
-- One automatic report of each kind per business and period.
drop index public.ai_reports_weekly_idx;
create unique index ai_reports_auto_idx on public.ai_reports (tenant_id, kind, period_from) where trigger in ('weekly', 'daily');

-- Same as before, plus 'daily' (service role only, briefings only).
create or replace function public.ai_save_report(p_tenant uuid, p_kind text, p_from timestamptz, p_to timestamptz,
  p_title text, p_body jsonb, p_metrics jsonb, p_usage uuid, p_trigger text default 'user') returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid; me uuid := auth.uid();
begin
  if p_trigger in ('weekly', 'daily') then
    if not app.is_service_role() then raise exception 'not authorized' using errcode = '42501'; end if;
    me := null;
  elsif p_trigger = 'user' then
    if not app.can_write(p_tenant, 'admin') then raise exception 'not authorized' using errcode = '42501'; end if;
  else
    raise exception 'invalid trigger' using errcode = '22023';
  end if;
  if (p_kind = 'briefing') <> (p_trigger = 'daily') then
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ai_usage where id = p_usage and tenant_id = p_tenant and status = 'succeeded'
                 and ((p_kind = 'briefing' and feature = 'briefing') or (p_kind <> 'briefing' and feature in ('insights', 'report')))) then
    raise exception 'AI request not found' using errcode = '22023';
  end if;
  if exists (select 1 from public.ai_reports where usage_id = p_usage) then
    raise exception 'already saved' using errcode = '23505';
  end if;
  insert into public.ai_reports (tenant_id, kind, period_from, period_to, title, body, metrics, usage_id, trigger, created_by)
  values (p_tenant, p_kind, p_from, p_to, left(trim(p_title), 160), p_body, p_metrics, p_usage, p_trigger, me)
  on conflict (tenant_id, kind, period_from) where trigger in ('weekly', 'daily') do nothing
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.ai_save_report(uuid, text, timestamptz, timestamptz, text, jsonb, jsonb, uuid, text) from public, anon;
grant execute on function public.ai_save_report(uuid, text, timestamptz, timestamptz, text, jsonb, jsonb, uuid, text) to authenticated, service_role;

-- Businesses with the morning briefing switched on, for the nightly job.
create function public.ai_briefing_tenants() returns table (tenant_id uuid, timezone text)
language sql stable security definer set search_path = '' as $$
  select s.tenant_id, coalesce(t.timezone, 'America/Boise')
  from public.ai_settings s join public.tenants t on t.id = s.tenant_id
  where app.is_service_role() and s.enabled and not s.platform_disabled and t.status = 'active'
    and coalesce((s.background ->> 'briefing')::boolean, false)
$$;
revoke all on function public.ai_briefing_tenants() from public, anon, authenticated;
grant execute on function public.ai_briefing_tenants() to service_role;
