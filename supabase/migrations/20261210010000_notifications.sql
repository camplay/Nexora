-- Milestone 2: in-app notifications.
--
--   notifications        one row per person per event, so "unread" and "mark read" are simple
--                        and RLS is one rule (your own rows). Written only by the triggers below
--                        (security definer); nobody inserts them from the app.
--   notification_prefs   which kinds a person has turned off, per business.
--
-- Events that notify (and who):
--   lead              a website form message arrives            staff and up
--   text              a customer texts in (collapses per chat)  staff and up
--   booking           a customer books online                   staff and up
--   approval          AI prepares an action that needs a yes    people who may approve that type
--   automation_failed an automation run fails (collapses)       admins and up
--
-- A failure here never blocks the event itself: each trigger catches its own errors and
-- raises a warning instead, so a lead is still saved if a notification can't be.
--
-- Two new tables are needed: nothing existing stores per-person read state.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('lead', 'text', 'booking', 'approval', 'automation_failed')),
  title text not null check (char_length(title) between 1 and 200),
  body text check (body is null or char_length(body) <= 300),
  -- Always a path inside this business's dashboard.
  href text not null check (href ~ '^/app/[a-z0-9-]+(/|\?|$)' and char_length(href) <= 300),
  -- Events with the same key collapse into one unread row (e.g. several texts in one chat).
  dedupe_key text check (dedupe_key is null or char_length(dedupe_key) <= 120),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_recent_idx on public.notifications (user_id, tenant_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id, tenant_id) where read_at is null;
create index notifications_tenant_idx on public.notifications (tenant_id);
create unique index notifications_dedupe_key on public.notifications (user_id, dedupe_key) where read_at is null and dedupe_key is not null;

create table public.notification_prefs (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  muted text[] not null default '{}' check (muted <@ array['lead', 'text', 'booking', 'approval', 'automation_failed']),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index notification_prefs_user_idx on public.notification_prefs (user_id);

alter table public.notifications enable row level security;
alter table public.notifications force row level security;
alter table public.notification_prefs enable row level security;
alter table public.notification_prefs force row level security;
revoke all on public.notifications, public.notification_prefs from anon, authenticated;

-- Your own notifications, in a business you can still open. Only read_at can change.
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and app.can_read(tenant_id));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and app.can_read(tenant_id))
  with check (user_id = (select auth.uid()) and app.can_read(tenant_id));
create policy notifications_delete on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, update on public.notification_prefs to authenticated;
create policy notification_prefs_select on public.notification_prefs for select to authenticated
  using (user_id = (select auth.uid()));
create policy notification_prefs_insert on public.notification_prefs for insert to authenticated
  with check (user_id = (select auth.uid()) and app.can_read(tenant_id));
create policy notification_prefs_update on public.notification_prefs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and app.can_read(tenant_id));

-- ---------------------------------------------------------------- fan-out
-- Sends one event to every member of the business at or above p_min_role who hasn't muted the
-- kind. p_path is the part after /app/<slug>. With a dedupe key, an unread row for the same
-- key is refreshed instead of adding another.
create function app.notify(
  p_tenant uuid, p_kind text, p_title text, p_body text, p_path text,
  p_min_role public.member_role default 'staff', p_dedupe text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_slug text;
begin
  select slug into v_slug from public.tenants where id = p_tenant and status = 'active';
  if v_slug is null then return; end if;
  insert into public.notifications as n (tenant_id, user_id, kind, title, body, href, dedupe_key)
  select p_tenant, m.user_id, p_kind, left(p_title, 200), left(p_body, 300), '/app/' || v_slug || coalesce(p_path, ''), p_dedupe
  from public.tenant_members m
  where m.tenant_id = p_tenant
    and app.role_rank(m.role) >= app.role_rank(p_min_role)
    and not exists (select 1 from public.notification_prefs p
                    where p.tenant_id = p_tenant and p.user_id = m.user_id and p_kind = any (p.muted))
  on conflict (user_id, dedupe_key) where read_at is null and dedupe_key is not null
  do update set title = excluded.title, body = excluded.body, href = excluded.href, created_at = now();
end $$;
revoke all on function app.notify(uuid, text, text, text, text, public.member_role, text) from public;

-- ---------------------------------------------------------------- triggers
create function app.notify_on_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if new.type <> 'form' then return new; end if;
  begin
    select name into v_name from public.contacts where id = new.contact_id;
    perform app.notify(new.tenant_id, 'lead', 'New website message from ' || coalesce(v_name, 'a customer'),
      left(new.body, 140), '/contacts/' || new.contact_id, 'staff', null);
  exception when others then
    raise warning 'notify_on_activity failed: %', sqlerrm;
  end;
  return new;
end $$;
create trigger activities_notify after insert on public.activities
  for each row execute function app.notify_on_activity();

create function app.notify_on_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_who text;
begin
  if new.direction <> 'inbound' then return new; end if;
  begin
    select coalesce(c.name, v.phone) into v_who
    from public.conversations v left join public.contacts c on c.id = v.contact_id
    where v.id = new.conversation_id;
    perform app.notify(new.tenant_id, 'text', 'New text from ' || coalesce(v_who, 'a customer'),
      left(new.body, 140), '/conversations?c=' || new.conversation_id, 'staff', 'text:' || new.conversation_id);
  exception when others then
    raise warning 'notify_on_message failed: %', sqlerrm;
  end;
  return new;
end $$;
create trigger messages_notify after insert on public.messages
  for each row execute function app.notify_on_message();

create function app.notify_on_appointment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if new.source <> 'website' then return new; end if;
  begin
    select name into v_name from public.contacts where id = new.contact_id;
    perform app.notify(new.tenant_id, 'booking', 'Booked online: ' || new.service_name,
      coalesce(v_name, 'A customer') || ' booked ' || to_char(new.starts_at at time zone
        coalesce((select timezone from public.tenants where id = new.tenant_id), 'UTC'), 'Dy Mon FMDD, FMHH12:MI AM'),
      '/appointments/' || new.id, 'staff', null);
  exception when others then
    raise warning 'notify_on_appointment failed: %', sqlerrm;
  end;
  return new;
end $$;
create trigger appointments_notify after insert on public.appointments
  for each row execute function app.notify_on_appointment();

create function app.notify_on_ai_action() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_role public.member_role;
begin
  if new.status <> 'proposed' or new.mode <> 'approval' then return new; end if;
  begin
    select coalesce(approver_role, 'staff') into v_role from public.ai_action_types where key = new.action_type;
    perform app.notify(new.tenant_id, 'approval', 'AI is waiting for your OK', left(new.summary, 140),
      '/ai/approvals', coalesce(v_role, 'staff'), null);
  exception when others then
    raise warning 'notify_on_ai_action failed: %', sqlerrm;
  end;
  return new;
end $$;
create trigger ai_actions_notify after insert on public.ai_actions
  for each row execute function app.notify_on_ai_action();

create function app.notify_on_automation_run() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if new.status <> 'failed' or old.status = 'failed' then return new; end if;
  begin
    select name into v_name from public.automations where id = new.automation_id;
    perform app.notify(new.tenant_id, 'automation_failed', 'Automation failed: ' || coalesce(v_name, 'an automation'),
      left(new.last_error, 140), '/automations/' || new.automation_id, 'admin', 'automation:' || new.automation_id);
  exception when others then
    raise warning 'notify_on_automation_run failed: %', sqlerrm;
  end;
  return new;
end $$;
create trigger automation_runs_notify after update of status on public.automation_runs
  for each row execute function app.notify_on_automation_run();

-- Housekeeping: read notifications go after 60 days, anything after 180. Runs daily from its
-- own pg_cron job (where pg_cron is installed, as on Supabase).
create function public.notifications_prune() returns integer
language sql security definer set search_path = '' as $$
  with gone as (
    delete from public.notifications
    where (read_at is not null and read_at < now() - interval '60 days') or created_at < now() - interval '180 days'
    returning 1)
  select count(*)::int from gone
$$;
revoke all on function public.notifications_prune() from public, anon, authenticated;
grant execute on function public.notifications_prune() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('nexora-notifications-prune', '15 10 * * *', 'select public.notifications_prune()');
  end if;
end $$;
