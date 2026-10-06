-- =====================================================================================
-- feed_viewer_overlay — everything personal the Home Feed needs for one page, in one read
--
-- The page itself (posts, journeys, events, help requests, stories) is identical for every
-- viewer and comes from the Worker's edge cache. What differs per viewer is small: which of
-- the posts on the page they liked / reposted / saved, which authors they have blocked, and —
-- on the first page — the order the recommendation engine ranks the posts and the story
-- authors in. The browser used to collect that with SIX requests per page (three interaction
-- reads, one block check, two ranking calls), each landing at its own moment and each
-- repainting the feed when it did: posts changed places after being read, like-states went
-- out and came back on with every new page. This returns all of it at once, so the page is
-- drawn once, in its final order, with its final state.
--
-- ADDITIVE. The frontend keeps the previous calls as its fallback until this exists
-- (src/lib/rpcFallback.ts), so this migration and that deploy can go in either order.
--
-- SECURITY INVOKER on purpose: the interaction tables are read under the caller's own
-- row-level security, exactly as the table reads this replaces were. The block check and the
-- rankings are delegated to the recommendation engine's own functions (rec_blocked_among,
-- rec_recommend), which are SECURITY DEFINER by design and answer only for auth.uid(). No
-- argument names a viewer; the viewer is always the caller.
--
-- VOLATILE because rec_recommend is: ranking records an exposure for fatigue control. That is
-- one call per surface per first page, as before — the rankings are only asked for when the
-- limits are > 0, and the frontend asks only for the first page of a feed it is opening.
-- =====================================================================================

create or replace function public.feed_viewer_overlay(
  p_post_ids uuid[],
  p_author_ids uuid[],
  p_rank_limit integer default 0,
  p_story_rank_limit integer default 0
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := auth.uid();
  -- Bounded: a page is at most tens of ids; a malformed payload must not become a scan.
  v_posts uuid[] := (coalesce(p_post_ids, '{}'::uuid[]))[1:200];
  v_authors uuid[] := (coalesce(p_author_ids, '{}'::uuid[]))[1:500];
  v_order jsonb := 'null'::jsonb;
  v_story_order jsonb := 'null'::jsonb;
begin
  if v_uid is null then
    return null;
  end if;

  -- Ids only, in rank order. The engine's reason codes are not needed to reorder a list the
  -- page already holds; anything that is not a uuid is dropped rather than trusted.
  if coalesce(p_rank_limit, 0) > 0 then
    select coalesce(jsonb_agg(to_jsonb((t.item ->> 'id')::uuid) order by t.ord), '[]'::jsonb)
      into v_order
      from jsonb_array_elements(
             coalesce(public.rec_recommend('home_feed', least(p_rank_limit, 100), 0) -> 'items', '[]'::jsonb)
           ) with ordinality as t(item, ord)
     where (t.item ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  end if;

  if coalesce(p_story_rank_limit, 0) > 0 then
    select coalesce(jsonb_agg(to_jsonb((t.item ->> 'id')::uuid) order by t.ord), '[]'::jsonb)
      into v_story_order
      from jsonb_array_elements(
             coalesce(public.rec_recommend('stories', least(p_story_rank_limit, 100), 0) -> 'items', '[]'::jsonb)
           ) with ordinality as t(item, ord)
     where (t.item ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  end if;

  return jsonb_build_object(
    'stamped', coalesce((
      select jsonb_agg(s.post_id) from public.stamps s
       where s.author_id = v_uid and s.post_id = any (v_posts)
    ), '[]'::jsonb),
    'reposted', coalesce((
      select jsonb_agg(r.post_id) from public.reposts r
       where r.author_id = v_uid and r.post_id = any (v_posts)
    ), '[]'::jsonb),
    'saved', coalesce((
      select jsonb_agg(i.post_id) from public.saved_items i
       where i.user_id = v_uid and i.item_type = 'post' and i.post_id = any (v_posts)
    ), '[]'::jsonb),
    'blocked', to_jsonb(public.rec_blocked_among(v_authors)),
    'order', v_order,
    'story_order', v_story_order
  );
end;
$function$;

comment on function public.feed_viewer_overlay(uuid[], uuid[], integer, integer) is
  'The caller''s personal layer over one Home Feed page (own likes/reposts/saves, blocked authors, ranked post and story order) in one read; see src/lib/feedOverlay.ts.';

-- Postgres grants EXECUTE on every new function to PUBLIC, and anon reaches it through that —
-- so both are named explicitly. Signed-in accounts only.
revoke all on function public.feed_viewer_overlay(uuid[], uuid[], integer, integer) from public, anon;
grant execute on function public.feed_viewer_overlay(uuid[], uuid[], integer, integer) to authenticated;
