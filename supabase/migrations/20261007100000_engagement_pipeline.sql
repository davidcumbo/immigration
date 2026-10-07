-- Shorts engagement pipeline: queued batches in, counters folded on a schedule.
-- Architecture plan (2026-10-06), phase 3 "fronteiras assíncronas". Written, NOT applied:
-- apply only with the owner's explicit go, after a begin…rollback rehearsal on production.
--
-- WHY
-- ----
-- shorts_record_engagement runs once per Short watched, in its own transaction. Two of its
-- writes land on rows that every viewer of the same Short shares — the Short's own counters
-- (UPDATE shorts) and its day row (short_daily_metrics) — so a viral Short serialises all of
-- its viewers on one row lock. It also inserts one short_view_events row per event, which at
-- 5 million active people is hundreds of millions of rows a day in the primary database.
--
-- WHAT THIS ADDS (nothing existing changes behaviour)
--   1. shorts_engagement_apply(...)       the per-viewer half of shorts_record_engagement, moved
--                                         out verbatim so the direct path and the queued path
--                                         share ONE implementation of the counting rules.
--   2. shorts_record_engagement           now delegates to it. Same arguments, same checks in
--                                         the same order, same writes, same answer — the suite
--                                         (supabase/tests/engagement_pipeline.sql) runs the
--                                         previous definition next to this one on identical
--                                         fixtures and compares every row both leave behind.
--   3. engagement_ingest_receipts         ids of queued messages already applied (idempotency:
--                                         delivery is at-least-once).
--   4. short_counter_deltas               append-only per-Short deltas. Appending never waits
--                                         on another viewer's lock; only the fold touches the
--                                         shared rows.
--   5. shorts_ingest_engagement_batch()   one call per queue delivery (≤100 messages), each
--                                         message in its own savepoint. service_role only.
--   6. shorts_fold_counter_deltas()       adds pending deltas to shorts + short_daily_metrics
--                                         and rescores the Shorts whose impressions crossed a
--                                         stride — once per run, not once per viewer.
--                                         service_role only; called by the Worker's cron.
--
-- What the queued path deliberately does NOT write: short_view_events. Raw events go to
-- Workers Analytics Engine at the edge (worker/events/shortsEngagement.ts). Only
-- shorts_cleanup_expired reads that table, and the direct path keeps writing it.
--
-- ROLLBACK (all additive; run in this order):
--   1. ENGAGEMENT_PIPELINE=drain, wait until the queue backlog and short_counter_deltas are 0,
--      then ENGAGEMENT_PIPELINE=off (docs/runbooks/engagement-pipeline.md).
--   2. Restore the previous shorts_record_engagement verbatim from
--      supabase/migrations/20260906090200_shorts_unified_bridge.sql (it does not call
--      shorts_engagement_apply), then:
--        drop function public.shorts_fold_counter_deltas(integer);
--        drop function public.shorts_ingest_engagement_batch(jsonb);
--        drop function public.engagement_try_timestamptz(text);
--        drop function public.shorts_engagement_apply(uuid, public.shorts, jsonb, text, boolean);
--        drop table public.short_counter_deltas;
--        drop table public.engagement_ingest_receipts;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 1. The shared per-viewer step
-- ════════════════════════════════════════════════════════════════════════════════════════
-- Everything shorts_record_engagement did between "this Short is visible to this viewer" and
-- "add the deltas to the shared rows", unchanged: lock the viewer's signal row, walk at most 25
-- events, apply the first-time-only rules, optionally record each raw event, update the
-- viewer's row. It returns the deltas instead of writing the shared rows itself, which is the
-- whole difference between the two paths.
--
-- The caller has already established who the viewer is and that the Short is visible to them;
-- this function is not reachable by any client role.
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
begin
  -- Lock this viewer's row for the whole batch so two concurrent flushes (a retry racing
  -- the original) cannot both count the same first view.
  insert into public.short_user_signals (short_id, user_id)
  values (p_short.id, p_uid)
  on conflict (short_id, user_id) do nothing;
  select * into v_sig from public.short_user_signals
   where short_id = p_short.id and user_id = p_uid for update;

  v_new_max_watch := v_sig.max_watch_ms;
  v_new_max_percent := v_sig.max_percent;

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
      -- A view is deduplicated per viewer per short per 24h and only counts once the
      -- player reports a meaningful watch. Entering the DOM is not a view.
      -- NOT v_counted also guards a batch that somehow carries two 'view' events: the
      -- snapshot in v_sig predates the loop, so without it both would pass.
      if not v_counted and v_watch >= 2000
         and (v_sig.counted_view_at is null or v_sig.counted_view_at < now() - interval '24 hours') then
        d_views := d_views + 1;
        v_counted := true;
        if v_sig.counted_view_at is null then d_unique := d_unique + 1; end if;
      end if;

    elsif v_type = 'watch' then
      -- Only the INCREASE over this viewer's previous best is added to the total, so
      -- replaying a video in a loop cannot inflate watch time without bound.
      if v_watch > v_new_max_watch then
        d_watch_ms := d_watch_ms + (v_watch - v_new_max_watch);
        v_new_max_watch := v_watch;
      end if;
      if v_percent > v_new_max_percent then v_new_max_percent := v_percent; end if;

    elsif v_type = 'completed' then
      if not v_sig.completed then d_completions := d_completions + 1; end if;
      v_new_max_percent := 100;

    elsif v_type = 'shared' then
      if not v_sig.shared then d_shares := d_shares + 1; end if;

    elsif v_type = 'profile_visit' then
      if not v_sig.visited_page then d_profile_visits := d_profile_visits + 1; end if;

    elsif v_type = 'followed' then
      if not v_sig.followed_after_view then d_follows := d_follows + 1; end if;

    elsif v_type = 'not_interested' then
      if not v_sig.not_interested then d_negatives := d_negatives + 1; end if;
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
  -- Only the INCREASE this batch achieved, so re-flushing the same watch cannot
  -- re-credit interest that was already counted.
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

comment on function public.shorts_engagement_apply(uuid, public.shorts, jsonb, text, boolean) is
  'Per-viewer Shorts engagement step shared by shorts_record_engagement (direct) and shorts_ingest_engagement_batch (queued). Locks and updates the viewer''s short_user_signals row and returns first-time-only deltas; never writes the shared shorts / short_daily_metrics rows. Not callable by client roles.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 2. The direct path, now delegating (observable behaviour unchanged)
-- ════════════════════════════════════════════════════════════════════════════════════════
create or replace function public.shorts_record_engagement(p_short_id uuid, p_events jsonb, p_surface text default 'for_you'::text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_short public.shorts;
  d jsonb;
  d_impressions integer;
begin
  if v_uid is null then
    -- Anonymous viewers may watch, but generate no telemetry: every write privilege for
    -- `anon` was revoked platform-wide, and inferring identity for them is not worth it.
    return jsonb_build_object('success', true, 'skipped', 'anonymous');
  end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then
    return jsonb_build_object('success', true, 'skipped', 'empty');
  end if;
  if not public.shorts_check_rate_limit('short_events', 600, 3600) then
    raise exception 'Too many engagement events.' using errcode = 'S0004';
  end if;
  if p_surface is null or p_surface not in ('for_you', 'following', 'page', 'direct') then
    p_surface := 'for_you';
  end if;

  select * into v_short from public.shorts where id = p_short_id;
  if not found or not public.shorts_is_visible(v_short) then
    -- Never surface whether the id exists: a deleted/rejected short and a made-up uuid
    -- answer identically.
    return jsonb_build_object('success', true, 'skipped', 'not_visible');
  end if;

  d := public.shorts_engagement_apply(v_uid, v_short, p_events, p_surface, true);
  d_impressions := (d->>'impressions')::integer;

  -- One aggregated write to the short, never one per event.
  update public.shorts
     set impressions_count = impressions_count + d_impressions,
         views_count = views_count + (d->>'views')::integer,
         unique_viewers_count = unique_viewers_count + (d->>'unique_viewers')::integer,
         completions_count = completions_count + (d->>'completions')::integer,
         shares_count = shares_count + (d->>'shares')::integer,
         follows_from_short_count = follows_from_short_count + (d->>'follows')::integer,
         negative_signals_count = negative_signals_count + (d->>'negatives')::integer,
         total_watch_ms = total_watch_ms + (d->>'watch_ms')::bigint
   where id = p_short_id;

  insert into public.short_daily_metrics as m
    (short_id, day, business_page_id, impressions, views, unique_viewers, watch_ms,
     completions, shares, follows, profile_visits, negatives)
  values (p_short_id, current_date, v_short.business_page_id, d_impressions,
          (d->>'views')::integer, (d->>'unique_viewers')::integer, (d->>'watch_ms')::bigint,
          (d->>'completions')::integer, (d->>'shares')::integer, (d->>'follows')::integer,
          (d->>'profile_visits')::integer, (d->>'negatives')::integer)
  on conflict (short_id, day) do update set
    impressions = m.impressions + excluded.impressions,
    views = m.views + excluded.views,
    unique_viewers = m.unique_viewers + excluded.unique_viewers,
    watch_ms = m.watch_ms + excluded.watch_ms,
    completions = m.completions + excluded.completions,
    shares = m.shares + excluded.shares,
    follows = m.follows + excluded.follows,
    profile_visits = m.profile_visits + excluded.profile_visits,
    negatives = m.negatives + excluded.negatives;

  -- Rescore on a stride rather than every batch: the ranking only has to be approximately
  -- fresh, and this keeps the write cost of a swipe flat.
  if d_impressions > 0
     and (v_short.impressions_count + d_impressions) / 25 > v_short.impressions_count / 25 then
    perform public.shorts_recompute_score(p_short_id);
  end if;

  -- Cross-surface learning: one call per batch, from deltas that are already
  -- first-time-only. Wrapped so a failure in the recommendation layer can never break
  -- Shorts playback telemetry, which is the more important of the two.
  begin
    perform public.rec_bridge_short_engagement(
      p_short_id, v_uid, (d->>'percent_gain')::integer, (d->>'completions')::integer,
      (d->>'replays')::integer, (d->>'shares')::integer, (d->>'follows')::integer,
      (d->>'profile_visits')::integer, (d->>'negatives')::integer);
  exception when others then
    null;
  end;

  return jsonb_build_object('success', true, 'events', (d->>'events')::integer);
end;
$function$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 3–4. Receipts and deltas — server-only tables
-- ════════════════════════════════════════════════════════════════════════════════════════
-- No text columns on purpose: the platform's event trigger attaches the text-safety trigger to
-- any table with one, and these are the hottest append paths in the queued design.
create table if not exists public.engagement_ingest_receipts (
  user_id uuid not null,
  event_id uuid not null,
  -- 1 = shorts.engagement. A number, not text, for the reason above.
  kind smallint not null default 1,
  received_at timestamptz not null default now(),
  primary key (user_id, event_id)
);
create index if not exists engagement_ingest_receipts_received_idx
  on public.engagement_ingest_receipts (received_at);

create table if not exists public.short_counter_deltas (
  id bigint generated always as identity primary key,
  short_id uuid not null,
  day date not null,
  business_page_id uuid not null,
  impressions bigint not null default 0,
  views bigint not null default 0,
  unique_viewers bigint not null default 0,
  watch_ms bigint not null default 0,
  completions bigint not null default 0,
  shares bigint not null default 0,
  follows bigint not null default 0,
  profile_visits bigint not null default 0,
  negatives bigint not null default 0,
  created_at timestamptz not null default now()
);

-- Fail closed: RLS on, no policy, and no table privileges for client roles (this project's
-- default privileges grant ALL to anon/authenticated on new tables — see reference notes).
alter table public.engagement_ingest_receipts enable row level security;
alter table public.short_counter_deltas enable row level security;
revoke all on table public.engagement_ingest_receipts from public, anon, authenticated;
revoke all on table public.short_counter_deltas from public, anon, authenticated;
grant select, insert, delete on table public.engagement_ingest_receipts to service_role;
grant select, insert, delete on table public.short_counter_deltas to service_role;

comment on table public.engagement_ingest_receipts is
  'Ids of queued engagement messages already applied, per account (at-least-once delivery made idempotent). Pruned after 7 days by shorts_fold_counter_deltas. Server-only.';
comment on table public.short_counter_deltas is
  'Append-only per-Short counter deltas from shorts_ingest_engagement_batch, folded into shorts and short_daily_metrics by shorts_fold_counter_deltas. Server-only.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 5. The queued path
-- ════════════════════════════════════════════════════════════════════════════════════════
-- A timestamp from a queued message, or null when it is not one. A message's text must never
-- be able to fail a whole delivery, and a cast in an ORDER BY would.
create or replace function public.engagement_try_timestamptz(p_value text)
returns timestamptz
language plpgsql
stable
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if p_value is null or length(p_value) > 64 then
    return null;
  end if;
  return p_value::timestamptz;
exception when others then
  return null;
end;
$function$;

revoke all on function public.engagement_try_timestamptz(text) from public, anon, authenticated;

-- p_batch is an array of messages built by the Worker after it verified the viewer's access
-- token (worker/events/shortsEngagement.ts, EngagementMessageV1):
--   { "v":1, "kind":"shorts.engagement", "id":<uuid>, "uid":<uuid>, "at":<iso>,
--     "items":[{ "short_id":<uuid>, "surface":<text>, "events":[{type, watch_ms?, percent?}] }] }
--
-- Each message runs in its own savepoint: one bad message is rolled back alone (its receipt
-- with it, so a retry can apply it later) and reported 'failed'; the rest of the delivery
-- commits. While a message is applied the function acts as that viewer — auth.uid() answers
-- the message's account — because the visibility and budget checks it shares with the direct
-- path read auth.uid(). The previous identity is restored before returning.
--
-- Returns { "results": [{ "id", "status" }] } with status one of
--   applied | duplicate | rate_limited | skipped | failed.
create or replace function public.shorts_ingest_engagement_batch(p_batch jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_msg jsonb;
  v_item jsonb;
  v_id uuid;
  v_uid uuid;
  v_at timestamptz;
  v_day date;
  v_short public.shorts;
  v_surface text;
  d jsonb;
  v_key text;
  v_status text;
  v_msg_deltas jsonb;
  v_deltas jsonb := '{}'::jsonb;
  v_results jsonb := '[]'::jsonb;
  v_seen integer := 0;
  v_prev_sub text := current_setting('request.jwt.claim.sub', true);
  v_prev_claims text := current_setting('request.jwt.claims', true);
begin
  if jsonb_typeof(p_batch) is distinct from 'array' then
    raise exception 'p_batch must be a JSON array' using errcode = '22023';
  end if;

  -- A canonical order — account, then the time the edge accepted the message, then its id —
  -- applies one viewer's flushes in the order they were made, and makes two concurrent
  -- deliveries take row locks in the same order, so they wait for each other instead of
  -- deadlocking. (Counted totals do not depend on this order; it keeps per-flush learning
  -- signals chronological.)
  for v_msg in
    select value from jsonb_array_elements(p_batch)
    order by value->>'uid', public.engagement_try_timestamptz(value->>'at'), value->>'id'
  loop
    v_seen := v_seen + 1;
    exit when v_seen > 100;

    begin
      if jsonb_typeof(v_msg) is distinct from 'object'
         or v_msg->>'v' is distinct from '1'
         or v_msg->>'kind' is distinct from 'shorts.engagement'
         or coalesce(v_msg->>'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or coalesce(v_msg->>'uid', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or jsonb_typeof(v_msg->'items') is distinct from 'array' then
        -- Unreadable now means unreadable forever: report it as skipped so it is acknowledged.
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_msg->>'id', 'status', 'skipped'));
        continue;
      end if;
      v_id := (v_msg->>'id')::uuid;
      v_uid := (v_msg->>'uid')::uuid;

      insert into public.engagement_ingest_receipts (user_id, event_id, kind)
      values (v_uid, v_id, 1)
      on conflict (user_id, event_id) do nothing;
      if not found then
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'duplicate'));
        continue;
      end if;

      -- The day the edge accepted the events, so a backlog drained after midnight still lands
      -- on the right day; a timestamp outside a sane window falls back to today.
      v_at := public.engagement_try_timestamptz(v_msg->>'at');
      if v_at is null or v_at > now() + interval '1 hour' or v_at < now() - interval '14 days' then
        v_at := now();
      end if;
      v_day := (v_at at time zone 'UTC')::date;

      perform set_config('request.jwt.claim.sub', v_uid::text, true);
      perform set_config('request.jwt.claims',
        jsonb_build_object('sub', v_uid, 'role', 'authenticated')::text, true);

      v_msg_deltas := '{}'::jsonb;
      -- The same budget as the direct path (one hit per flush, 600 an hour). The receipt is
      -- kept either way: a retried copy must not spend the budget twice.
      if not public.shorts_check_rate_limit('short_events', 600, 3600) then
        v_status := 'rate_limited';
      else
        for v_item in
          select value from jsonb_array_elements(v_msg->'items')
          order by value->>'short_id'
          limit 8
        loop
          continue when coalesce(v_item->>'short_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
          continue when jsonb_typeof(v_item->'events') is distinct from 'array'
                     or jsonb_array_length(v_item->'events') = 0;

          select * into v_short from public.shorts where id = (v_item->>'short_id')::uuid;
          continue when not found or not public.shorts_is_visible(v_short);

          v_surface := v_item->>'surface';
          if v_surface is null or v_surface not in ('for_you', 'following', 'page', 'direct') then
            v_surface := 'for_you';
          end if;

          d := public.shorts_engagement_apply(v_uid, v_short, v_item->'events', v_surface, false);

          begin
            perform public.rec_bridge_short_engagement(
              v_short.id, v_uid, (d->>'percent_gain')::integer, (d->>'completions')::integer,
              (d->>'replays')::integer, (d->>'shares')::integer, (d->>'follows')::integer,
              (d->>'profile_visits')::integer, (d->>'negatives')::integer);
          exception when others then
            null;
          end;

          v_key := v_short.id::text || '|' || v_day::text;
          v_msg_deltas := jsonb_set(v_msg_deltas, array[v_key], jsonb_build_object(
            'short_id', v_short.id,
            'day', v_day,
            'business_page_id', v_short.business_page_id,
            'impressions', coalesce((v_msg_deltas->v_key->>'impressions')::bigint, 0) + (d->>'impressions')::bigint,
            'views', coalesce((v_msg_deltas->v_key->>'views')::bigint, 0) + (d->>'views')::bigint,
            'unique_viewers', coalesce((v_msg_deltas->v_key->>'unique_viewers')::bigint, 0) + (d->>'unique_viewers')::bigint,
            'watch_ms', coalesce((v_msg_deltas->v_key->>'watch_ms')::bigint, 0) + (d->>'watch_ms')::bigint,
            'completions', coalesce((v_msg_deltas->v_key->>'completions')::bigint, 0) + (d->>'completions')::bigint,
            'shares', coalesce((v_msg_deltas->v_key->>'shares')::bigint, 0) + (d->>'shares')::bigint,
            'follows', coalesce((v_msg_deltas->v_key->>'follows')::bigint, 0) + (d->>'follows')::bigint,
            'profile_visits', coalesce((v_msg_deltas->v_key->>'profile_visits')::bigint, 0) + (d->>'profile_visits')::bigint,
            'negatives', coalesce((v_msg_deltas->v_key->>'negatives')::bigint, 0) + (d->>'negatives')::bigint
          ));
        end loop;
        v_status := 'applied';
      end if;

      -- Only a message whose every statement succeeded reaches this line, so only its deltas
      -- join the delivery's total (plpgsql variables are not rolled back with a savepoint).
      for v_key, d in select key, value from jsonb_each(v_msg_deltas) loop
        v_deltas := jsonb_set(v_deltas, array[v_key], jsonb_build_object(
          'short_id', d->'short_id',
          'day', d->'day',
          'business_page_id', d->'business_page_id',
          'impressions', coalesce((v_deltas->v_key->>'impressions')::bigint, 0) + (d->>'impressions')::bigint,
          'views', coalesce((v_deltas->v_key->>'views')::bigint, 0) + (d->>'views')::bigint,
          'unique_viewers', coalesce((v_deltas->v_key->>'unique_viewers')::bigint, 0) + (d->>'unique_viewers')::bigint,
          'watch_ms', coalesce((v_deltas->v_key->>'watch_ms')::bigint, 0) + (d->>'watch_ms')::bigint,
          'completions', coalesce((v_deltas->v_key->>'completions')::bigint, 0) + (d->>'completions')::bigint,
          'shares', coalesce((v_deltas->v_key->>'shares')::bigint, 0) + (d->>'shares')::bigint,
          'follows', coalesce((v_deltas->v_key->>'follows')::bigint, 0) + (d->>'follows')::bigint,
          'profile_visits', coalesce((v_deltas->v_key->>'profile_visits')::bigint, 0) + (d->>'profile_visits')::bigint,
          'negatives', coalesce((v_deltas->v_key->>'negatives')::bigint, 0) + (d->>'negatives')::bigint
        ));
      end loop;
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', v_status));
    exception
      when data_exception or foreign_key_violation then
        -- Deterministic: a value that cannot be read (class 22, e.g. a non-numeric watch_ms in a
        -- hand-made message) or an account deleted between the view and this delivery
        -- (short_user_signals.user_id → profiles). Retrying cannot succeed and would only fill
        -- the dead letter queue, so it is reported as skipped — with its SQLSTATE, for the log.
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'id', v_msg->>'id', 'status', 'skipped', 'sqlstate', sqlstate));
      when others then
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'id', v_msg->>'id', 'status', 'failed', 'sqlstate', sqlstate));
    end;
  end loop;

  perform set_config('request.jwt.claim.sub', coalesce(v_prev_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_prev_claims, ''), true);

  -- One delta row per Short and day for the whole delivery. Rows that carry nothing are not
  -- written: an impression-free batch of skipped Shorts costs no append at all.
  insert into public.short_counter_deltas
    (short_id, day, business_page_id, impressions, views, unique_viewers, watch_ms,
     completions, shares, follows, profile_visits, negatives)
  select (value->>'short_id')::uuid, (value->>'day')::date, (value->>'business_page_id')::uuid,
         (value->>'impressions')::bigint, (value->>'views')::bigint, (value->>'unique_viewers')::bigint,
         (value->>'watch_ms')::bigint, (value->>'completions')::bigint, (value->>'shares')::bigint,
         (value->>'follows')::bigint, (value->>'profile_visits')::bigint, (value->>'negatives')::bigint
    from jsonb_each(v_deltas)
   where (value->>'impressions')::bigint + (value->>'views')::bigint + (value->>'unique_viewers')::bigint
       + (value->>'watch_ms')::bigint + (value->>'completions')::bigint + (value->>'shares')::bigint
       + (value->>'follows')::bigint + (value->>'profile_visits')::bigint + (value->>'negatives')::bigint > 0;

  return jsonb_build_object('results', v_results);
end;
$function$;

revoke all on function public.shorts_ingest_engagement_batch(jsonb) from public, anon, authenticated;
grant execute on function public.shorts_ingest_engagement_batch(jsonb) to service_role;

comment on function public.shorts_ingest_engagement_batch(jsonb) is
  'Applies up to 100 queued Shorts engagement messages in one call (worker/events/consumer.ts). Per-message savepoints, idempotent by (account, message id), same counting rules as shorts_record_engagement; shared counters are appended to short_counter_deltas, never written directly. service_role only.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 6. The fold
-- ════════════════════════════════════════════════════════════════════════════════════════
-- Moves pending deltas into the shared rows: ONE update per Short and one upsert per Short-day
-- per run, however many viewers contributed. Called every 5 minutes by the Worker's cron; a
-- run that finds another fold in progress returns at once instead of queueing behind it.
create or replace function public.shorts_fold_counter_deltas(p_limit integer default 20000)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20000), 1), 100000);
  v_rows integer := 0;
  v_shorts integer := 0;
  v_rescore uuid[] := '{}';
  v_id uuid;
  v_pruned integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.shorts_fold_counter_deltas')) then
    return jsonb_build_object('skipped', 'busy');
  end if;

  with picked as (
    select id from public.short_counter_deltas order by id limit v_limit for update skip locked
  ), gone as (
    delete from public.short_counter_deltas d using picked where d.id = picked.id
    returning d.short_id, d.day, d.business_page_id, d.impressions, d.views, d.unique_viewers,
              d.watch_ms, d.completions, d.shares, d.follows, d.profile_visits, d.negatives
  ), per_day as (
    select short_id, day, (array_agg(business_page_id))[1] as business_page_id,
           sum(impressions) as impressions, sum(views) as views, sum(unique_viewers) as unique_viewers,
           sum(watch_ms) as watch_ms, sum(completions) as completions, sum(shares) as shares,
           sum(follows) as follows, sum(profile_visits) as profile_visits, sum(negatives) as negatives
      from gone group by short_id, day
  ), per_short as (
    select short_id, sum(impressions) as impressions, sum(views) as views,
           sum(unique_viewers) as unique_viewers, sum(watch_ms) as watch_ms,
           sum(completions) as completions, sum(shares) as shares, sum(follows) as follows,
           sum(negatives) as negatives
      from per_day group by short_id
  ), upd as (
    update public.shorts s
       set impressions_count = s.impressions_count + p.impressions,
           views_count = s.views_count + p.views,
           unique_viewers_count = s.unique_viewers_count + p.unique_viewers,
           completions_count = s.completions_count + p.completions,
           shares_count = s.shares_count + p.shares,
           follows_from_short_count = s.follows_from_short_count + p.follows,
           negative_signals_count = s.negative_signals_count + p.negatives,
           total_watch_ms = s.total_watch_ms + p.watch_ms
      from per_short p
     where s.id = p.short_id
    returning s.id, (s.impressions_count - p.impressions) / 25 < s.impressions_count / 25 as crossed
  ), daily as (
    insert into public.short_daily_metrics as m
      (short_id, day, business_page_id, impressions, views, unique_viewers, watch_ms,
       completions, shares, follows, profile_visits, negatives)
    select pd.short_id, pd.day, pd.business_page_id, pd.impressions, pd.views, pd.unique_viewers,
           pd.watch_ms, pd.completions, pd.shares, pd.follows, pd.profile_visits, pd.negatives
      from per_day pd
      -- A Short deleted since its viewers' events were queued has no row to count against.
      where exists (select 1 from public.shorts s where s.id = pd.short_id)
    on conflict (short_id, day) do update set
      impressions = m.impressions + excluded.impressions,
      views = m.views + excluded.views,
      unique_viewers = m.unique_viewers + excluded.unique_viewers,
      watch_ms = m.watch_ms + excluded.watch_ms,
      completions = m.completions + excluded.completions,
      shares = m.shares + excluded.shares,
      follows = m.follows + excluded.follows,
      profile_visits = m.profile_visits + excluded.profile_visits,
      negatives = m.negatives + excluded.negatives
    returning 1
  )
  select (select count(*) from gone),
         (select count(*) from upd),
         coalesce((select array_agg(id) from upd where crossed), '{}')
    into v_rows, v_shorts, v_rescore;

  -- Same stride as the direct path: a Short is rescored when its impressions cross a
  -- multiple of 25 — here once per fold, however many crossings the fold contained.
  foreach v_id in array v_rescore loop
    perform public.shorts_recompute_score(v_id);
  end loop;

  -- Receipts only have to outlive redelivery and dead-letter replay; a week is ample.
  with old as (
    select user_id, event_id from public.engagement_ingest_receipts
     where received_at < now() - interval '7 days'
     limit 20000
  )
  delete from public.engagement_ingest_receipts r
   using old where r.user_id = old.user_id and r.event_id = old.event_id;
  get diagnostics v_pruned = row_count;

  return jsonb_build_object(
    'rows', v_rows,
    'shorts', v_shorts,
    'rescored', coalesce(array_length(v_rescore, 1), 0),
    'receipts_pruned', v_pruned
  );
end;
$function$;

revoke all on function public.shorts_fold_counter_deltas(integer) from public, anon, authenticated;
grant execute on function public.shorts_fold_counter_deltas(integer) to service_role;

comment on function public.shorts_fold_counter_deltas(integer) is
  'Folds short_counter_deltas into shorts and short_daily_metrics (one write per Short per run) and rescores Shorts whose impressions crossed a 25 stride; prunes receipts older than 7 days. Called by the Worker cron. service_role only.';

-- PostgREST picks the new functions up without a restart.
notify pgrst, 'reload schema';
