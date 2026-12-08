-- Phase 3, part 2: website contact form.
--
-- A visitor's message on a live site becomes (or updates) a contact, opens a lead in the
-- business's default pipeline with the page it came from, and lands on the contact's
-- timeline. The server route checks spam protection first, then calls submit_site_form()
-- with the service-role key. Visitors and signed-in users can't call it directly.

create table public.form_submissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  site_id uuid not null,
  contact_id uuid,
  lead_id uuid,
  page text check (page is null or char_length(page) <= 500),
  payload jsonb not null default '{}'::jsonb,
  ip_hash text check (ip_hash is null or char_length(ip_hash) <= 128),
  created_at timestamptz not null default now(),
  foreign key (site_id, tenant_id) references public.sites (id, tenant_id) on delete cascade,
  foreign key (contact_id, tenant_id) references public.contacts (id, tenant_id) on delete set null (contact_id),
  foreign key (lead_id, tenant_id) references public.leads (id, tenant_id) on delete set null (lead_id)
);
create index form_submissions_tenant_idx on public.form_submissions (tenant_id, created_at desc);
create index form_submissions_site_ip_idx on public.form_submissions (site_id, ip_hash, created_at desc);
create index form_submissions_contact_idx on public.form_submissions (contact_id);
create index form_submissions_lead_idx on public.form_submissions (lead_id);

alter table public.form_submissions enable row level security;
alter table public.form_submissions force row level security;
revoke all on public.form_submissions from anon, authenticated;
grant select on public.form_submissions to authenticated;
create policy form_submissions_select on public.form_submissions for select to authenticated
  using (app.can_read(tenant_id));

-- ---------------------------------------------------------------- submit

create function public.submit_site_form(
  p_site uuid,
  p_name text,
  p_email text,
  p_phone text,
  p_message text,
  p_service text,
  p_page text,
  p_utm jsonb,
  p_ip_hash text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.sites;
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_name text := left(nullif(trim(coalesce(p_name, '')), ''), 160);
  v_message text := left(nullif(trim(coalesce(p_message, '')), ''), 5000);
  v_service text := left(nullif(trim(coalesce(p_service, '')), ''), 120);
  v_page text := left(nullif(trim(coalesce(p_page, '')), ''), 500);
  v_utm jsonb := '{}'::jsonb;
  v_contact uuid;
  v_new_contact boolean := false;
  v_lead uuid;
  v_stage public.pipeline_stages;
  v_recent int;
  k text;
begin
  select si.* into s from public.sites si
    join public.tenants t on t.id = si.tenant_id and t.status = 'active'
    where si.id = p_site and si.status = 'live';
  if s.id is null then
    raise exception 'site not accepting messages' using errcode = 'P0002';
  end if;

  if v_name is null then raise exception 'name required' using errcode = '22023'; end if;
  if v_email is null and v_phone is null then raise exception 'email or phone required' using errcode = '22023'; end if;
  if v_email is not null and (v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 254) then
    raise exception 'invalid email' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'invalid phone' using errcode = '22023';
  end if;

  -- Rate limit: 5 messages per visitor per site per 10 minutes, 200 per site per hour.
  if p_ip_hash is not null then
    select count(*) into v_recent from public.form_submissions
      where site_id = s.id and ip_hash = p_ip_hash and created_at > now() - interval '10 minutes';
    if v_recent >= 5 then raise exception 'too many messages' using errcode = '54000'; end if;
  end if;
  select count(*) into v_recent from public.form_submissions
    where site_id = s.id and created_at > now() - interval '1 hour';
  if v_recent >= 200 then raise exception 'too many messages' using errcode = '54000'; end if;

  -- Only known tracking keys, short values.
  if jsonb_typeof(p_utm) = 'object' then
    foreach k in array array['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'referrer'] loop
      if jsonb_typeof(p_utm -> k) = 'string' and char_length(p_utm ->> k) between 1 and 300 then
        v_utm := v_utm || jsonb_build_object(k, p_utm ->> k);
      end if;
    end loop;
  end if;

  -- Same person? Match on email first, then phone.
  if v_email is not null then
    select id into v_contact from public.contacts where tenant_id = s.tenant_id and email = v_email;
  end if;
  if v_contact is null and v_phone is not null then
    select id into v_contact from public.contacts where tenant_id = s.tenant_id and phone = v_phone;
  end if;

  if v_contact is null then
    insert into public.contacts (tenant_id, name, email, phone, source)
      values (s.tenant_id, v_name, v_email, v_phone, 'website')
      returning id into v_contact;
    v_new_contact := true;
  else
    -- Fill in what we didn't have, without taking a number or email another contact uses.
    update public.contacts c set
      email = coalesce(c.email, case when v_email is not null and not exists (
        select 1 from public.contacts o where o.tenant_id = s.tenant_id and o.email = v_email) then v_email end),
      phone = coalesce(c.phone, case when v_phone is not null and not exists (
        select 1 from public.contacts o where o.tenant_id = s.tenant_id and o.phone = v_phone) then v_phone end)
    where c.id = v_contact;
  end if;

  -- One lead per request, unless this person already sent one in the last hour that's still open.
  select l.id into v_lead from public.leads l
    join public.pipeline_stages st on st.id = l.stage_id and st.kind = 'open'
    where l.tenant_id = s.tenant_id and l.contact_id = v_contact and l.source = 'website'
      and l.created_at > now() - interval '1 hour'
    order by l.created_at desc limit 1;

  if v_lead is null then
    select st.* into v_stage from public.pipelines p
      join public.pipeline_stages st on st.pipeline_id = p.id and st.kind = 'open'
      where p.tenant_id = s.tenant_id and p.is_default
      order by st.position, st.created_at limit 1;
    if v_stage.id is not null then
      insert into public.leads (tenant_id, contact_id, pipeline_id, stage_id, title, service, source, source_page, utm, position)
        values (s.tenant_id, v_contact, v_stage.pipeline_id, v_stage.id,
                coalesce(v_service, 'Website request'), v_service, 'website', v_page, v_utm,
                coalesce((select min(position) - 1 from public.leads where stage_id = v_stage.id), 0))
        returning id into v_lead;
    end if;
  end if;

  insert into public.activities (tenant_id, contact_id, lead_id, type, body, meta)
    values (s.tenant_id, v_contact, v_lead, 'form', v_message,
            jsonb_strip_nulls(jsonb_build_object('page', v_page, 'service', v_service, 'name', v_name,
                                                 'email', v_email, 'phone', v_phone)));

  insert into public.form_submissions (tenant_id, site_id, contact_id, lead_id, page, payload, ip_hash)
    values (s.tenant_id, s.id, v_contact, v_lead, v_page,
            jsonb_strip_nulls(jsonb_build_object('name', v_name, 'email', v_email, 'phone', v_phone,
                                                 'message', v_message, 'service', v_service, 'utm', v_utm)),
            p_ip_hash);

  return jsonb_build_object(
    'tenant_id', s.tenant_id,
    'tenant_slug', (select slug from public.tenants where id = s.tenant_id),
    'business_name', (select name from public.tenants where id = s.tenant_id),
    'site_name', s.name,
    'contact_id', v_contact,
    'lead_id', v_lead,
    'new_contact', v_new_contact,
    -- Who to tell: the business's owners.
    'notify', coalesce((select jsonb_agg(pr.email order by pr.email) from public.tenant_members m
                          join public.profiles pr on pr.id = m.user_id
                          where m.tenant_id = s.tenant_id and m.role = 'owner'), '[]'::jsonb)
  );
end $$;

revoke all on function public.submit_site_form(uuid, text, text, text, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_site_form(uuid, text, text, text, text, text, text, jsonb, text) to service_role;
