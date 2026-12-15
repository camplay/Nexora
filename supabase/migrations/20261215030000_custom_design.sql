-- Custom designs: a page can carry a complete hand-built HTML document instead of blocks.
-- Used when Nexora builds a business a custom site (for example an existing design that
-- moves over as is). The public site serves that document exactly, and its booking
-- widget and analytics still talk to Nexora.
--
-- Only platform admins can set or change custom_html: it can hold scripts, so letting a
-- business write it would let anyone with a login put code on a Nexora-served page.

alter table public.pages
  add column custom_html text
  check (custom_html is null or (octet_length(custom_html) between 1 and 2000000));

-- Writes go through the signed-in user's own access; the trigger below limits them to
-- platform admins. (New pages never carry one: insert has no grant for this column.)
grant update (custom_html) on public.pages to authenticated;

comment on column public.pages.custom_html is
  'Full HTML document served instead of the page''s blocks. Platform admins only.';

-- Published snapshots include the document. Pages without one keep exactly the old
-- snapshot shape, so publishing after this change does not create new versions for them.
create or replace function app.page_snapshot(p public.pages) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('title', p.title, 'seo', p.seo, 'noindex', p.noindex, 'sections', p.sections)
         || case when p.custom_html is null then '{}'::jsonb
                 else jsonb_build_object('customHtml', p.custom_html) end
$$;

create function app.pages_custom_html_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Service-role jobs and the SQL editor have no signed-in user.
  if auth.uid() is null or app.is_platform_admin() then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.custom_html is not null)
     or (tg_op = 'UPDATE' and new.custom_html is distinct from old.custom_html) then
    raise exception 'Custom designs are managed by Nexora.' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger pages_custom_html_guard before insert or update on public.pages
  for each row execute function app.pages_custom_html_guard();

-- Which published paths of a live site are custom designs. The request router calls this
-- (with the publishable key) to send those paths to the raw-document route.
create function public.site_custom_paths(p_key text)
returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.path order by p.path), '{}')
  from public.sites si
  join public.tenants t on t.id = si.tenant_id and t.status = 'active'
  join public.pages p on p.site_id = si.id
  join public.page_versions v on v.id = p.published_version_id
  where si.status = 'live'
    and v.content ? 'customHtml'
    and (case when position('.' in p_key) > 0
              then si.id = (select d.site_id from public.domains d where d.hostname = lower(p_key))
              else si.slug = lower(p_key) end)
$$;

revoke all on function public.site_custom_paths(text) from public;
grant execute on function public.site_custom_paths(text) to anon, authenticated, service_role;
revoke all on function app.pages_custom_html_guard() from public, anon, authenticated;
