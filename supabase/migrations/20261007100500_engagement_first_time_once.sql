-- Shorts engagement: a first-time-only signal counts once even when it repeats inside one batch.
-- Depends on 20261007100000_engagement_pipeline.sql. Written, NOT applied (owner's go needed).
--
-- THE BUG (present in production since 20260826090200, preserved verbatim by 20261007100000)
--   shorts_record_engagement decides "first time?" for completed, shared, profile_visit,
--   followed and not_interested by reading the viewer's row as it was BEFORE the batch
--   (v_sig). Two `completed` events in one flush — a Short that loops and finishes twice
--   before the viewer swipes, two taps on Share — both see "not yet", so the Short's
--   completions_count / shares_count / follows / negatives rise by 2, while the same two
--   events sent in two separate flushes rise by 1. The `view` branch already guarded against
--   exactly this with its own local flag (v_counted); the other five did not.
--
-- THE FIX
--   The same guard for the other five: each flag is copied from the viewer's row once, and
--   set the moment it is counted, so the rest of the batch sees it. Nothing else changes.
--   Counters only ever move by less than before, never more, and only for batches that
--   carried a repeat.
--
-- Both paths pick it up: the direct shorts_record_engagement and the queued
-- shorts_ingest_engagement_batch share this function.
--
-- ROLLBACK: re-run section 1 of 20261007100000_engagement_pipeline.sql (the verbatim body).

create or replace function public.shorts_engagement_apply(
  p_uid uuid,
  p_short public.shorts,
  p_events jsonb,
  p_surface text,
  p_record_raw_events boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_sig public.short_user_signals;
  ev jsonb;
  v_type text;
  v_watch integer;
  v_percent smallint;
  d_impressions integer := 0;
  d_views integer := 0;
  d_unique integer := 0;
  d_completions integer := 0;
  d_shares integer := 0;
  d_follows integer := 0;
  d_profile_visits integer := 0;
  d_negatives integer := 0;
  d_watch_ms bigint := 0;
  v_new_max_watch integer;
  v_new_max_percent smallint;
  v_counted boolean := false;
  v_events_seen integer := 0;
  d_replays integer := 0;
  v_percent_gain integer := 0;
  -- What this viewer has already done, updated as the batch counts it.
  v_completed boolean;
  v_shared boolean;
  v_visited boolean;
  v_followed boolean;
  v_not_interested boolean;
begin
  insert into public.short_user_signals (short_id, user_id)
  values (p_short.id, p_uid)
  on conflict (short_id, user_id) do nothing;
  select * into v_sig from public.short_user_signals
   where short_id = p_short.id and user_id = p_uid for update;

  v_new_max_watch := v_sig.max_watch_ms;
  v_new_max_percent := v_sig.max_percent;
  v_completed := v_sig.completed;
  v_shared := v_sig.shared;
  v_visited := v_sig.visited_page;
  v_followed := v_sig.followed_after_view;
  v_not_interested := v_sig.not_interested;

  for ev in select value from jsonb_array_elements(p_events) limit 25 loop
    v_events_seen := v_events_seen + 1;
    v_type := ev->>'type';
    v_watch := least(greatest(coalesce(nullif(ev->>'watch_ms', '')::integer, 0), 0), 900000);
    v_percent := least(greatest(coalesce(nullif(ev->>'percent', '')::smallint, 0), 0), 100);

    continue when v_type is null or v_type not in (
      'impression','view','watch','completed','replayed','skipped',
      'shared','profile_visit','followed','not_interested'
    );

    if v_type = 'impression' then
      d_impressions := d_impressions + 1;

    elsif v_type = 'view' then
      if not v_counted and v_watch >= 2000
         and (v_sig.counted_view_at is null or v_sig.counted_view_at < now() - interval '24 hours') then
        d_views := d_views + 1;
        v_counted := true;
        if v_sig.counted_view_at is null then d_unique := d_unique + 1; end if;
      end if;

    elsif v_type = 'watch' then
      if v_watch > v_new_max_watch then
        d_watch_ms := d_watch_ms + (v_watch - v_new_max_watch);
        v_new_max_watch := v_watch;
      end if;
      if v_percent > v_new_max_percent then v_new_max_percent := v_percent; end if;

    elsif v_type = 'completed' then
      if not v_completed then d_completions := d_completions + 1; v_completed := true; end if;
      v_new_max_percent := 100;

    elsif v_type = 'shared' then
      if not v_shared then d_shares := d_shares + 1; v_shared := true; end if;

    elsif v_type = 'profile_visit' then
      if not v_visited then d_profile_visits := d_profile_visits + 1; v_visited := true; end if;

    elsif v_type = 'followed' then
      if not v_followed then d_follows := d_follows + 1; v_followed := true; end if;

    elsif v_type = 'not_interested' then
      if not v_not_interested then d_negatives := d_negatives + 1; v_not_interested := true; end if;
    end if;

    if p_record_raw_events then
      insert into public.short_view_events
        (short_id, user_id, business_page_id, event_type, watch_ms, percent_watched, surface)
      values (p_short.id, p_uid, p_short.business_page_id, v_type,
              nullif(v_watch, 0), nullif(v_percent, 0), p_surface);
    end if;
  end loop;

  select count(*)::integer into d_replays
    from jsonb_array_elements(p_events) e where e.value->>'type' = 'replayed';
  v_percent_gain := greatest(0, coalesce(v_new_max_percent, 0) - coalesce(v_sig.max_percent, 0));

  update public.short_user_signals
     set last_seen_at = now(),
         impressions = impressions + d_impressions,
         max_watch_ms = v_new_max_watch,
         max_percent = v_new_max_percent,
         replays = replays + d_replays,
         counted_view_at = case when v_counted then now() else counted_view_at end,
         completed = completed or d_completions > 0,
         shared = shared or d_shares > 0,
         visited_page = visited_page or d_profile_visits > 0,
         followed_after_view = followed_after_view or d_follows > 0,
         not_interested = not_interested or d_negatives > 0,
         updated_at = now()
   where short_id = p_short.id and user_id = p_uid;

  return jsonb_build_object(
    'events', v_events_seen,
    'impressions', d_impressions,
    'views', d_views,
    'unique_viewers', d_unique,
    'watch_ms', d_watch_ms,
    'completions', d_completions,
    'shares', d_shares,
    'follows', d_follows,
    'profile_visits', d_profile_visits,
    'negatives', d_negatives,
    'replays', d_replays,
    'percent_gain', v_percent_gain
  );
end;
$function$;

revoke all on function public.shorts_engagement_apply(uuid, public.shorts, jsonb, text, boolean)
  from public, anon, authenticated;
