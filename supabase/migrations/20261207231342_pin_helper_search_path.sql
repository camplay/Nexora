-- Pin search_path on the two helper functions flagged by the Supabase security advisor
-- (function_search_path_mutable). Neither reads tables, so behaviour is unchanged.
alter function app.role_rank(public.member_role) set search_path = '';
alter function app.set_updated_at() set search_path = '';
