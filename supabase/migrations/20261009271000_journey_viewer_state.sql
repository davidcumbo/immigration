-- ════════════════════════════════════════════════════════════════════════════════════════
-- Journey cards: the viewer's state for a whole page in ONE call
-- ════════════════════════════════════════════════════════════════════════════════════════
--
-- WHAT IT REPLACES. Every journey card (src/components/TurismoJourneyFeedCard.tsx) asked for its
-- own state when it mounted: three reads straight from the browser — turismo_journey_stamps,
-- turismo_journey_reposts and saved_items, each `journey_id = <one id> and <me>` — and, on a
-- profile page, a fourth for the card's counters (turismo_journeys likes/comments/reposts).
-- pg_stat_statements on 2026-10-09, over 36.96 days: 6 597, 6 593 and 6 592 calls of those three
-- shapes and 148 of the counters read, one set per card. A page of N journey cards cost 3N
-- requests on the Home and 4N on a profile.
--
-- 1. journey_viewer_state(p_ids) — for a page of journey ids: which of them the CALLER stamped,
--    reposted and saved, and the journeys' live counters. One call per page: the profile page's
--    journey tab, and the Home whenever the aggregator does not carry it (below).
--    SECURITY INVOKER: it runs under the caller's own RLS, answers only about the caller
--    (auth.uid(), never a parameter) and only about journeys the caller may read — published, or
--    their own — so a draft's counters never reach another account.
--    BOUNDED: more than 200 ids is refused (22023), never silently cut. The client sends at most
--    100 per call (JOURNEY_STATE_BATCH_MAX in src/lib/journeyViewerState.ts).
--
-- 2. feed_page_overlay(p_post_ids, p_author_ids, p_journey_ids) — the Home aggregator's one
--    per-page database call (worker/feed/aggregator.ts) now also carries the page's journey
--    state, so a Home page costs NO request of its own for its journey cards. An OVERLOAD, not a
--    replacement: the two-argument function is untouched — it is what the Worker in production
--    calls today, and what the new Worker falls back to on a 404 from this one — and this one is
--    exactly that function's answer plus a `journeys` key, with no copy of its SQL.
--    No default on p_journey_ids, on purpose: PostgREST picks among overloads by the argument
--    names a request sends, and a default would make a two-key call match both (PGRST203).
--
-- GRANTS. Both functions read auth.uid() and answer null without a session: authenticated and
-- service_role only — not anon, not PUBLIC (re-stated explicitly below; they are new functions,
-- but the explicit form is what survives a future CREATE OR REPLACE review).
--
-- ROLLBACK:
--   drop function public.feed_page_overlay(uuid[], uuid[], uuid[]);
--   drop function public.journey_viewer_state(uuid[]);
--   The Worker then gets a 404 for the three-argument call and repeats the two-argument one (its
--   answer carries no journeys); the client gets PGRST202 for journey_viewer_state and reads the
--   three tables once per page instead (src/lib/journeyViewerState.ts). Nothing breaks.

create or replace function public.journey_viewer_state(p_ids uuid[])
returns jsonb
language plpgsql
stable
security invoker
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[] := coalesce(p_ids, '{}'::uuid[]);
begin
  if v_uid is null then
    return null;
  end if;
  if cardinality(v_ids) > 200 then
    raise exception 'journey_viewer_state: at most 200 journey ids per call, got %', cardinality(v_ids)
      using errcode = '22023';
  end if;

  return jsonb_build_object(
    'stamped', coalesce((
      select jsonb_agg(s.journey_id) from public.turismo_journey_stamps s
       where s.author_id = v_uid and s.journey_id = any (v_ids)
    ), '[]'::jsonb),
    'reposted', coalesce((
      select jsonb_agg(r.journey_id) from public.turismo_journey_reposts r
       where r.author_id = v_uid and r.journey_id = any (v_ids)
    ), '[]'::jsonb),
    'saved', coalesce((
      select jsonb_agg(i.journey_id) from public.saved_items i
       where i.user_id = v_uid and i.item_type = 'journey' and i.journey_id = any (v_ids)
    ), '[]'::jsonb),
    -- The live counters of the journeys asked about, as the caller may see them (RLS applies).
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', j.id,
               'likes_count', coalesce(j.likes_count, 0),
               'comments_count', coalesce(j.comments_count, 0),
               'reposts_count', coalesce(j.reposts_count, 0)))
        from public.turismo_journeys j
       where j.id = any (v_ids)
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.journey_viewer_state(uuid[]) from public, anon;
grant execute on function public.journey_viewer_state(uuid[]) to authenticated, service_role;

comment on function public.journey_viewer_state(uuid[]) is
  'Journey cards: which of the given journeys the caller stamped / reposted / saved, and their live counters. One call per page (src/lib/journeyViewerState.ts). SECURITY INVOKER; refuses more than 200 ids.';

create or replace function public.feed_page_overlay(p_post_ids uuid[], p_author_ids uuid[], p_journey_ids uuid[])
returns jsonb
language plpgsql
stable
security invoker
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_page jsonb := public.feed_page_overlay(p_post_ids, p_author_ids);
begin
  -- Without a session the two-argument answer is null, and so is this one.
  if v_page is null then
    return null;
  end if;
  return v_page || jsonb_build_object('journeys', public.journey_viewer_state(p_journey_ids));
end;
$function$;

revoke all on function public.feed_page_overlay(uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.feed_page_overlay(uuid[], uuid[], uuid[]) to authenticated, service_role;

comment on function public.feed_page_overlay(uuid[], uuid[], uuid[]) is
  'Home aggregator: feed_page_overlay(p_post_ids, p_author_ids) plus a `journeys` key — journey_viewer_state(p_journey_ids) — so the page''s journey cards cost no request of their own. One call per page (worker/feed/aggregator.ts).';

notify pgrst, 'reload schema';
