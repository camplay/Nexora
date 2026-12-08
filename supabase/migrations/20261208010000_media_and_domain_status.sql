-- Phase 2, part 2: an image library per business (Supabase Storage) and domain status
-- updates from the Vercel domain check.

-- ---------------------------------------------------------------- image library
-- One public bucket. Every file lives under "<tenant id>/", and the policies below let only
-- that business's owners and admins add or remove files there. Files are public by URL
-- because they appear on public websites; file names are random, so nobody can guess them.
-- SVG is not allowed: it can carry scripts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-media', 'site-media', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- The business that owns a file, read from the first folder of its path. Null when the path
-- does not start with a business id, so such files match no policy.
create function app.media_tenant(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case
    when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(p_name, '/', 1)::uuid
  end
$$;
grant execute on function app.media_tenant(text) to authenticated, service_role;

create policy "nexora site-media read" on storage.objects for select to authenticated
  using (bucket_id = 'site-media' and app.can_read(app.media_tenant(name)));

create policy "nexora site-media upload" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'site-media'
    and name ~ '^[0-9a-f-]{36}/[a-z0-9][a-z0-9-]{0,80}\.(jpg|jpeg|png|webp|gif|avif)$'
    and app.can_write(app.media_tenant(name), 'admin'));

create policy "nexora site-media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'site-media' and app.can_write(app.media_tenant(name), 'admin'));
-- No update policy: files are never overwritten, so a published page never changes under you.

-- How many places in the current website drafts or live versions use a file. Runs as the
-- caller, so it only sees that caller's own business. Used to stop deleting an image in use.
create function public.media_usage(p_url text) returns integer
language sql stable security invoker set search_path = '' as $$
  select case when coalesce(p_url, '') = '' then 0 else (
    (select count(*) from public.pages p where strpos(p.sections::text, p_url) > 0
       or strpos(p.seo::text, p_url) > 0)
    + (select count(*) from public.pages p join public.page_versions v on v.id = p.published_version_id
       where strpos(v.content::text, p_url) > 0)
    + (select count(*) from public.sites s
       where strpos(concat_ws(' ', s.theme::text, s.settings::text,
                              s.published_theme::text, s.published_settings::text), p_url) > 0)
  )::integer end
$$;
revoke all on function public.media_usage(text) from public, anon;
grant execute on function public.media_usage(text) to authenticated, service_role;

-- ---------------------------------------------------------------- domain status
-- Platform admins record what Vercel reports for a domain (DNS and certificate status).
create function public.admin_set_domain_status(p_domain uuid, p_status public.domain_status, p_detail jsonb)
returns public.domains
language plpgsql security definer set search_path = '' as $$
declare d public.domains;
begin
  if not app.is_platform_admin() then
    raise exception 'only platform admins can manage domains' using errcode = '42501';
  end if;
  update public.domains
     set status = p_status,
         status_detail = coalesce(p_detail, '{}'::jsonb) || jsonb_build_object('checked_at', now()),
         verified_at = case when p_status = 'active' then coalesce(verified_at, now()) else verified_at end
   where id = p_domain
  returning * into d;
  if not found then raise exception 'domain not found' using errcode = 'P0002'; end if;
  return d;
end $$;
revoke all on function public.admin_set_domain_status(uuid, public.domain_status, jsonb) from public, anon;
grant execute on function public.admin_set_domain_status(uuid, public.domain_status, jsonb)
  to authenticated, service_role;
