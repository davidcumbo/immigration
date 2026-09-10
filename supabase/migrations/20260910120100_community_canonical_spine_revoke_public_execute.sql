-- Postgres grants EXECUTE to the PUBLIC pseudo-role by default on function
-- creation; REVOKE ... FROM anon, authenticated alone does not touch that
-- default, so anon could still call these via PostgREST. Must revoke from
-- PUBLIC explicitly, then re-grant only to authenticated.
revoke execute on function public.community_id_for_country(uuid) from public;
revoke execute on function public.community_chapter_for_city(uuid, text) from public;
revoke execute on function public.community_scope_of(uuid, uuid) from public;

grant execute on function public.community_id_for_country(uuid) to authenticated;
grant execute on function public.community_chapter_for_city(uuid, text) to authenticated;
grant execute on function public.community_scope_of(uuid, uuid) to authenticated;
