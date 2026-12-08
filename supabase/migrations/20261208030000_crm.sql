-- Phase 3: CRM. Contacts, pipelines and stages, leads, an activity timeline and follow-up tasks.
--
-- Same rules as the rest of the schema: every row carries tenant_id, RLS is forced, child rows
-- reference their parent together with tenant_id so they can never point across businesses,
-- and table grants are column by column. Staff and up can work the CRM; viewers can read;
-- deleting contacts and leads, and changing the pipeline, needs an admin.

create type public.stage_kind as enum ('open', 'won', 'lost');
create type public.activity_type as enum ('note', 'call', 'email', 'sms', 'stage_change', 'form', 'created');

-- ---------------------------------------------------------------- contacts
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 160),
  email text check (email is null or (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and char_length(email) <= 254)),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  address text check (address is null or char_length(address) <= 300),
  source text not null default 'manual' check (source in ('manual', 'website', 'phone', 'referral', 'import', 'other')),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id)
);
create index contacts_tenant_created_idx on public.contacts (tenant_id, created_at desc);
create unique index contacts_tenant_email_key on public.contacts (tenant_id, email) where email is not null;
create unique index contacts_tenant_phone_key on public.contacts (tenant_id, phone) where phone is not null;
create index contacts_tags_idx on public.contacts using gin (tags);
create index contacts_created_by_idx on public.contacts (created_by);
create trigger contacts_updated_at before update on public.contacts
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------- pipelines + stages
create table public.pipelines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, tenant_id)
);
create index pipelines_tenant_idx on public.pipelines (tenant_id);
create unique index pipelines_one_default on public.pipelines (tenant_id) where is_default;

create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  pipeline_id uuid not null,
  name text not null check (char_length(trim(name)) between 1 and 60),
  position integer not null default 0,
  kind public.stage_kind not null default 'open',
  created_at timestamptz not null default now(),
  unique (id, tenant_id),
  unique (id, pipeline_id),
  foreign key (pipeline_id, tenant_id) references public.pipelines (id, tenant_id) on delete cascade
);
create index pipeline_stages_pipeline_idx on public.pipeline_stages (pipeline_id, position);
create index pipeline_stages_tenant_idx on public.pipeline_stages (tenant_id);

-- ---------------------------------------------------------------- leads
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  contact_id uuid not null,
  pipeline_id uuid not null,
  stage_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 160),
  service text check (service is null or char_length(service) <= 120),
  value_cents integer check (value_cents is null or value_cents between 0 and 100000000),
  source text not null default 'manual' check (source in ('manual', 'website', 'phone', 'referral', 'import', 'other')),
  source_page text check (source_page is null or char_length(source_page) <= 500),
  utm jsonb not null default '{}'::jsonb,
  assigned_to uuid references public.profiles (id) on delete set null,
  position double precision not null default 0,
  closed_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, tenant_id),
  foreign key (contact_id, tenant_id) references public.contacts (id, tenant_id) on delete cascade,
  foreign key (pipeline_id, tenant_id) references public.pipelines (id, tenant_id) on delete cascade,
  -- The stage must belong to the lead's pipeline (and so to the same business).
  foreign key (stage_id, pipeline_id) references public.pipeline_stages (id, pipeline_id)
);
create index leads_tenant_idx on public.leads (tenant_id, created_at desc);
create index leads_stage_idx on public.leads (stage_id, position);
create index leads_contact_idx on public.leads (contact_id);
create index leads_pipeline_idx on public.leads (pipeline_id);
create index leads_assigned_idx on public.leads (assigned_to);
create index leads_created_by_idx on public.leads (created_by);
create trigger leads_updated_at before update on public.leads
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------- activities (timeline)
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  contact_id uuid not null,
  lead_id uuid,
  type public.activity_type not null,
  body text check (body is null or char_length(body) <= 5000),
  meta jsonb not null default '{}'::jsonb,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (contact_id, tenant_id) references public.contacts (id, tenant_id) on delete cascade,
  -- Deleting a lead keeps its history on the contact.
  foreign key (lead_id, tenant_id) references public.leads (id, tenant_id) on delete set null (lead_id)
);
create index activities_contact_idx on public.activities (contact_id, created_at desc);
create index activities_lead_idx on public.activities (lead_id);
create index activities_tenant_idx on public.activities (tenant_id, created_at desc);
create index activities_actor_idx on public.activities (actor_id);

-- ---------------------------------------------------------------- tasks (follow-ups)
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  contact_id uuid,
  lead_id uuid,
  title text not null check (char_length(trim(title)) between 1 and 200),
  due_at timestamptz,
  assigned_to uuid references public.profiles (id) on delete set null,
  done_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (contact_id, tenant_id) references public.contacts (id, tenant_id) on delete cascade,
  foreign key (lead_id, tenant_id) references public.leads (id, tenant_id) on delete cascade
);
create index tasks_open_idx on public.tasks (tenant_id, due_at) where done_at is null;
create index tasks_contact_idx on public.tasks (contact_id);
create index tasks_lead_idx on public.tasks (lead_id);
create index tasks_assigned_idx on public.tasks (assigned_to);
create index tasks_created_by_idx on public.tasks (created_by);

-- ---------------------------------------------------------------- RLS + grants
alter table public.contacts enable row level security;
alter table public.contacts force row level security;
alter table public.pipelines enable row level security;
alter table public.pipelines force row level security;
alter table public.pipeline_stages enable row level security;
alter table public.pipeline_stages force row level security;
alter table public.leads enable row level security;
alter table public.leads force row level security;
alter table public.activities enable row level security;
alter table public.activities force row level security;
alter table public.tasks enable row level security;
alter table public.tasks force row level security;

revoke all on public.contacts, public.pipelines, public.pipeline_stages, public.leads,
  public.activities, public.tasks from anon, authenticated;

-- contacts: staff+ add and edit, admin+ delete
grant select, delete on public.contacts to authenticated;
grant insert (tenant_id, name, email, phone, address, source, tags) on public.contacts to authenticated;
grant update (name, email, phone, address, source, tags) on public.contacts to authenticated;
create policy contacts_select on public.contacts for select to authenticated
  using (app.can_read(tenant_id));
create policy contacts_insert on public.contacts for insert to authenticated
  with check (app.can_write(tenant_id, 'staff'));
create policy contacts_update on public.contacts for update to authenticated
  using (app.can_write(tenant_id, 'staff')) with check (app.can_write(tenant_id, 'staff'));
create policy contacts_delete on public.contacts for delete to authenticated
  using (app.can_write(tenant_id, 'admin'));

-- pipelines and stages: everyone reads, admin+ changes
grant select, delete on public.pipelines, public.pipeline_stages to authenticated;
grant insert (tenant_id, name) on public.pipelines to authenticated;
grant update (name) on public.pipelines to authenticated;
grant insert (tenant_id, pipeline_id, name, position, kind) on public.pipeline_stages to authenticated;
grant update (name, position, kind) on public.pipeline_stages to authenticated;
create policy pipelines_select on public.pipelines for select to authenticated using (app.can_read(tenant_id));
create policy pipelines_insert on public.pipelines for insert to authenticated with check (app.can_write(tenant_id, 'admin'));
create policy pipelines_update on public.pipelines for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));
create policy pipelines_delete on public.pipelines for delete to authenticated
  using (app.can_write(tenant_id, 'admin') and not is_default);
create policy pipeline_stages_select on public.pipeline_stages for select to authenticated using (app.can_read(tenant_id));
create policy pipeline_stages_insert on public.pipeline_stages for insert to authenticated with check (app.can_write(tenant_id, 'admin'));
create policy pipeline_stages_update on public.pipeline_stages for update to authenticated
  using (app.can_write(tenant_id, 'admin')) with check (app.can_write(tenant_id, 'admin'));
create policy pipeline_stages_delete on public.pipeline_stages for delete to authenticated
  using (app.can_write(tenant_id, 'admin'));

-- leads: staff+ add, edit and move between stages; admin+ delete
grant select, delete on public.leads to authenticated;
grant insert (tenant_id, contact_id, pipeline_id, stage_id, title, service, value_cents, source, source_page, utm, assigned_to, position)
  on public.leads to authenticated;
grant update (stage_id, title, service, value_cents, assigned_to, position) on public.leads to authenticated;
create policy leads_select on public.leads for select to authenticated using (app.can_read(tenant_id));
create policy leads_insert on public.leads for insert to authenticated with check (app.can_write(tenant_id, 'staff'));
create policy leads_update on public.leads for update to authenticated
  using (app.can_write(tenant_id, 'staff')) with check (app.can_write(tenant_id, 'staff'));
create policy leads_delete on public.leads for delete to authenticated using (app.can_write(tenant_id, 'admin'));

-- activities: staff+ log notes, calls, emails and texts as themselves; the author or an admin
-- may delete a note. System entries (stage changes, form submissions) come from triggers.
grant select, delete on public.activities to authenticated;
grant insert (tenant_id, contact_id, lead_id, type, body) on public.activities to authenticated;
create policy activities_select on public.activities for select to authenticated using (app.can_read(tenant_id));
create policy activities_insert on public.activities for insert to authenticated
  with check (app.can_write(tenant_id, 'staff') and type in ('note', 'call', 'email', 'sms'));
create policy activities_delete on public.activities for delete to authenticated
  using (type in ('note', 'call', 'email', 'sms')
         and ((actor_id = (select auth.uid()) and app.can_write(tenant_id, 'staff')) or app.can_write(tenant_id, 'admin')));

-- tasks: staff+ manage
grant select, delete on public.tasks to authenticated;
grant insert (tenant_id, contact_id, lead_id, title, due_at, assigned_to) on public.tasks to authenticated;
grant update (title, due_at, assigned_to, done_at) on public.tasks to authenticated;
create policy tasks_select on public.tasks for select to authenticated using (app.can_read(tenant_id));
create policy tasks_insert on public.tasks for insert to authenticated with check (app.can_write(tenant_id, 'staff'));
create policy tasks_update on public.tasks for update to authenticated
  using (app.can_write(tenant_id, 'staff')) with check (app.can_write(tenant_id, 'staff'));
create policy tasks_delete on public.tasks for delete to authenticated using (app.can_write(tenant_id, 'staff'));

-- ---------------------------------------------------------------- automatic fields
-- Who did it is always the signed-in user, never a value from the client.
create function app.crm_stamp_actor() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'activities' then
    new.actor_id := auth.uid();
  else
    new.created_by := auth.uid();
  end if;
  return new;
end $$;
create trigger contacts_stamp before insert on public.contacts for each row execute function app.crm_stamp_actor();
create trigger leads_stamp before insert on public.leads for each row execute function app.crm_stamp_actor();
create trigger tasks_stamp before insert on public.tasks for each row execute function app.crm_stamp_actor();
create trigger activities_stamp before insert on public.activities for each row
  when (new.type in ('note', 'call', 'email', 'sms')) execute function app.crm_stamp_actor();

-- An assignee must be a member of the business.
create function app.crm_check_assignee() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null and not exists (
    select 1 from public.tenant_members m where m.tenant_id = new.tenant_id and m.user_id = new.assigned_to) then
    raise exception 'assignee is not a member of this business' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger leads_check_assignee before insert or update of assigned_to on public.leads
  for each row execute function app.crm_check_assignee();
create trigger tasks_check_assignee before insert or update of assigned_to on public.tasks
  for each row execute function app.crm_check_assignee();

-- Lead lifecycle: closed_at follows the stage kind, and the timeline records creation and
-- every stage move. Runs as the table owner so members can't forge system entries.
create function app.crm_lead_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare from_stage public.pipeline_stages; to_stage public.pipeline_stages;
begin
  select * into to_stage from public.pipeline_stages where id = new.stage_id;
  if tg_op = 'INSERT' then
    insert into public.activities (tenant_id, contact_id, lead_id, type, body, meta, actor_id)
    values (new.tenant_id, new.contact_id, new.id, 'created', new.title,
            jsonb_build_object('stage', to_stage.name, 'source', new.source), auth.uid());
  elsif new.stage_id is distinct from old.stage_id then
    select * into from_stage from public.pipeline_stages where id = old.stage_id;
    insert into public.activities (tenant_id, contact_id, lead_id, type, body, meta, actor_id)
    values (new.tenant_id, new.contact_id, new.id, 'stage_change', new.title,
            jsonb_build_object('from', from_stage.name, 'to', to_stage.name, 'kind', to_stage.kind), auth.uid());
  end if;
  return null;
end $$;
create trigger leads_events after insert or update of stage_id on public.leads
  for each row execute function app.crm_lead_events();

create function app.crm_lead_closed() returns trigger
language plpgsql set search_path = '' as $$
declare k public.stage_kind;
begin
  select kind into k from public.pipeline_stages where id = new.stage_id;
  if k = 'open' then
    new.closed_at := null;
  elsif tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id then
    new.closed_at := now();
  end if;
  return new;
end $$;
create trigger leads_closed before insert or update of stage_id on public.leads
  for each row execute function app.crm_lead_closed();

-- ---------------------------------------------------------------- default pipeline
-- Every business starts with a pipeline that fits home-service work. Admins can rename,
-- reorder and add stages later.
create function app.crm_create_default_pipeline(p_tenant uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare pid uuid;
begin
  select id into pid from public.pipelines where tenant_id = p_tenant and is_default;
  if pid is not null then return pid; end if;
  insert into public.pipelines (tenant_id, name, is_default) values (p_tenant, 'Sales', true) returning id into pid;
  insert into public.pipeline_stages (tenant_id, pipeline_id, name, position, kind) values
    (p_tenant, pid, 'New lead', 0, 'open'),
    (p_tenant, pid, 'Contacted', 1, 'open'),
    (p_tenant, pid, 'Estimate sent', 2, 'open'),
    (p_tenant, pid, 'Booked', 3, 'open'),
    (p_tenant, pid, 'Won', 4, 'won'),
    (p_tenant, pid, 'Lost', 5, 'lost');
  return pid;
end $$;

create function app.crm_on_tenant_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.crm_create_default_pipeline(new.id);
  return null;
end $$;
create trigger tenants_default_pipeline after insert on public.tenants
  for each row execute function app.crm_on_tenant_created();

-- Existing businesses get theirs now.
select app.crm_create_default_pipeline(id) from public.tenants;

revoke all on function app.crm_stamp_actor(), app.crm_check_assignee(), app.crm_lead_events(),
  app.crm_lead_closed(), app.crm_create_default_pipeline(uuid), app.crm_on_tenant_created() from public;
