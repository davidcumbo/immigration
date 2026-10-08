-- ════════════════════════════════════════════════════════════════════════════════════════
-- Home aggregator, step 2 — the per-page overlay WITH the posts' live counters
-- ════════════════════════════════════════════════════════════════════════════════════════
--
-- The aggregator (worker/feed/aggregator.ts) draws a page from cards hydrated by id and cached
-- for hours (feed_hydrate_posts → KV). A card's text and media are stable for that long; its
-- like/comment/repost counters are not. Rather than forgetting a card every time someone likes
-- it (one cache invalidation per like — the write amplification this whole design exists to
-- avoid), the counters travel SEPARATELY, with the one per-viewer call the page already makes:
-- this function answers the viewer's stamps/reposts/saves/blocks for the page's ids (exactly
-- what feed_viewer_overlay answers today, minus the database-side ranking the Worker now does)
-- PLUS the current counters of those same ids — one indexed read by primary key.
--
-- feed_viewer_overlay is left untouched: the Feed's current path keeps calling it, and the
-- aggregator falls back to it (counters then stay as hydrated) while this one is absent.
--
-- SECURITY INVOKER on purpose: it runs under the caller's own RLS, as feed_viewer_overlay does.
-- Bounded inputs (200 posts, 500 authors) so a malformed payload cannot become a scan.
--
-- ROLLBACK: drop function public.feed_page_overlay(uuid[], uuid[]);
--           (the Worker falls back to feed_viewer_overlay on the resulting 404.)

create or replace function public.feed_page_overlay(p_post_ids uuid[], p_author_ids uuid[])
returns jsonb
language plpgsql
stable
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_posts uuid[] := (coalesce(p_post_ids, '{}'::uuid[]))[1:200];
  v_authors uuid[] := (coalesce(p_author_ids, '{}'::uuid[]))[1:500];
begin
  if v_uid is null then
    return null;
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
    -- The live counters of the page's posts, as the viewer may see them (RLS applies).
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'likes_count', coalesce(p.likes_count, 0),
               'comments_count', coalesce(p.comments_count, 0),
               'reposts_count', coalesce(p.reposts_count, 0)))
        from public.posts p
       where p.id = any (v_posts)
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.feed_page_overlay(uuid[], uuid[]) from public, anon;
grant execute on function public.feed_page_overlay(uuid[], uuid[]) to authenticated;

comment on function public.feed_page_overlay(uuid[], uuid[]) is
  'Home aggregator: the viewer''s stamps/reposts/saves for a page of post ids, blocked authors among the given ids, and the posts'' live counters. One call per page (worker/feed/aggregator.ts). Bounded to 200 posts / 500 authors.';

notify pgrst, 'reload schema';
