-- The feed's community-help card shows what the request is FOR (the owner, 2026-10-30: "além de
-- aparecer título, deve aparecer também o propósito").
--
-- WHAT WAS MISSING
--   community_help_public_list() already returns `description` (the Comunidade page and the
--   request's own page show it), but get_cached_feed_page's `help` array copied only the title,
--   the place, the money and the progress. The feed card therefore had no purpose to show.
--
-- WHAT THIS DOES
--   Adds `r.description` to the `help` projection of get_cached_feed_page — one column, nothing
--   else. It is the same text for every viewer (public_list never branches on the caller), so it
--   is safe in the shared cache entry. The function is patched IN PLACE from its live definition,
--   so a change made to it since 20261015190000 is kept; it refuses, changing nothing, if the
--   projection is not exactly the one this was written against, and does nothing on a second run.
--
-- BACKWARD COMPATIBLE: the client reads `description` only when it is there. Until this is applied
-- (and while the Worker's cache entries expire), the card simply shows no purpose line.
--
-- NOT APPLIED BY THE ASSISTANT. Rehearse in a transaction that is rolled back, then apply on the
-- owner's approval:
--   begin; \i 20261030090000_feed_help_description.sql;
--   select jsonb_path_query_first(public.get_cached_feed_page(0, null), '$.help[0]'); rollback;
-- (the help element then has a "description" key; with no request published it is null).

do $patch$
declare
  v_oid oid := to_regprocedure('public.get_cached_feed_page(integer, timestamptz)');
  v_def text;
  v_old constant text := 'r.confirmed_gross, r.progress_pct, coalesce(r.reviewed_at, r.created_at) as created_at';
  v_new constant text := 'r.confirmed_gross, r.progress_pct, r.description, coalesce(r.reviewed_at, r.created_at) as created_at';
begin
  if v_oid is null then
    raise exception 'get_cached_feed_page(integer, timestamptz) does not exist';
  end if;
  v_def := pg_get_functiondef(v_oid);

  if position(v_new in v_def) > 0 then
    raise notice 'get_cached_feed_page already carries the help description; nothing to do';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'get_cached_feed_page: the help projection is not the expected one (found % times); refusing to patch',
      (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  end if;

  execute replace(v_def, v_old, v_new);
end
$patch$;

notify pgrst, 'reload schema';
