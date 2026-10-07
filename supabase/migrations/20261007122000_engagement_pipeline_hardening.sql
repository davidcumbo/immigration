-- ════════════════════════════════════════════════════════════════════════════════════════
-- Shorts engagement pipeline — hardening for the real operating budget
-- ════════════════════════════════════════════════════════════════════════════════════════
-- Written, NOT applied: apply only with the owner's explicit go, after 20261007100000 and
-- 20261007100500, following a begin…rollback rehearsal on production.
--
-- WHAT THE ADVERSARIAL REVIEW FOUND (2026-10-07), verified against the live catalogue:
--   * PostgREST runs every service_role call under the `authenticator` role's settings —
--     statement_timeout = 8 s, lock_timeout = 8 s (pg_roles.rolconfig; service_role has none of
--     its own). A 100-message batch and a 20 000-row fold were each ONE statement; past 8 s
--     Postgres cancels them (SQLSTATE 57014, which PL/pgSQL's WHEN OTHERS deliberately does not
--     catch), the whole delivery is retried as a unit, and a fold that cannot finish picks the
--     same oldest rows forever.
--   * The fold also rescored every crossed Short and pruned receipts inside that same statement,
--     holding row locks on the Shorts' rows through all of it.
--   * The 600/hour budget was charged at APPLY time: draining a backlog turned normal viewing
--     into permanent `rate_limited` loss; and one hit covered a message of up to 8 Shorts.
--
-- WHAT CHANGES (all additive; no table is altered, no counting rule changes):
--   1. shorts_check_rate_limit_at(...)   the same budget, charged in the hour the edge ACCEPTED
--                                        the flush, and per Short (one hit per item).
--   2. shorts_ingest_engagement_batch    self-bounding: stops starting new messages after
--      (jsonb, integer)                  p_budget_ms (default 4 000 ms) and answers only for
--                                        the messages it processed — the consumer retries the
--                                        rest individually (worker/events/consumer.ts), so a
--                                        slow delivery commits partial progress instead of
--                                        rolling back whole. Duplicate Shorts inside one
--                                        message count once. A swallowed bridge error is
--                                        reported in the result so a storm is visible.
--   3. shorts_fold_counter_deltas        small by default (2 000 rows), two deterministic
--                                        writes (shorts, then day rows — the direct path's
--                                        order), NO rescoring and NO pruning inside; reports how
--                                        much is still pending so the Worker loops until drained.
--   4. shorts_rescore_pending            the Shorts whose impressions crossed a stride, rescored
--      + shorts_rescore_pending_apply    in bounded calls outside the fold's transaction.
--   5. engagement_prune(integer)         receipts (7 days) and stale rate-limit windows (2 days)
--                                        deleted in chunks, in their own calls, until drained.
--
-- THE ROLE TIMEOUT ITSELF is a project decision the owner takes separately:
--   alter role service_role set statement_timeout = '30s';
--   alter role service_role set lock_timeout = '5s';
--   notify pgrst, 'reload config';
-- Everything here is sized to finish well inside the 8 s that applies today.
--
-- RETENTION CONTRACT: receipts live 7 days; the queue and its dead-letter queue must be created
-- with a retention of at most 7 days (`--message-retention-period-secs 604800`), so a replay
-- can never find its receipt gone. docs/runbooks/engagement-pipeline.md.
--
-- ROLLBACK (to the 20261007100000 definitions):
--   drop function public.engagement_prune(integer);
--   drop function public.shorts_rescore_pending_apply(integer);
--   drop table public.shorts_rescore_pending;         -- a work list; losing it delays a rescore
--   drop function public.shorts_ingest_engagement_batch(jsonb, integer);
--   drop function public.shorts_check_rate_limit_at(text, integer, integer, timestamptz);
--   then re-run sections 5 and 6 of 20261007100000 (the previous batch and fold).

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 1. The budget, charged in the hour the events happened
-- ════════════════════════════════════════════════════════════════════════════════════════
-- Same table, same arithmetic as shorts_check_rate_limit; the window comes from p_at instead
-- of now(), and there is no opportunistic DELETE (engagement_prune does that, bounded).
create or replace function public.shorts_check_rate_limit_at(
  p_bucket text, p_max integer, p_window_seconds integer, p_at timestamptz)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_window timestamptz;
  v_hits integer;
begin
  if v_uid is null then return false; end if;
  v_window := to_timestamp(floor(extract(epoch from coalesce(p_at, now())) / p_window_seconds) * p_window_seconds);

  insert into public.shorts_rate_limits (user_id, bucket, window_start, hits)
  values (v_uid, p_bucket, v_window, 1)
  on conflict (user_id, bucket, window_start)
  do update set hits = public.shorts_rate_limits.hits + 1
  returning hits into v_hits;

  return v_hits <= p_max;
end;
$function$;

revoke all on function public.shorts_check_rate_limit_at(text, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.shorts_check_rate_limit_at(text, integer, integer, timestamptz) to service_role;

comment on function public.shorts_check_rate_limit_at(text, integer, integer, timestamptz) is
  'shorts_check_rate_limit with the window taken from p_at (the time the edge accepted the events) instead of now(), so a drained backlog is charged to the hours it happened in. No opportunistic pruning (see engagement_prune). Used by shorts_ingest_engagement_batch only.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 2. The batch: self-bounding, one hit per Short, charged at acceptance time
-- ════════════════════════════════════════════════════════════════════════════════════════
-- Returns { "results": [{ "id", "status", "sqlstate"?, "bridge_sqlstate"? }],
--           "processed", "total", "elapsed_ms" }.
-- A message with no entry in `results` was not reached within the budget: it is retried.
drop function if exists public.shorts_ingest_engagement_batch(jsonb);

create or replace function public.shorts_ingest_engagement_batch(p_batch jsonb, p_budget_ms integer default 4000)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_started timestamptz := clock_timestamp();
  v_budget interval := make_interval(secs => least(greatest(coalesce(p_budget_ms, 4000), 0), 7000) / 1000.0);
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
  v_bridge_sqlstate text;
  v_msg_deltas jsonb;
  v_deltas jsonb := '{}'::jsonb;
  v_results jsonb := '[]'::jsonb;
  v_seen integer := 0;
  v_processed integer := 0;
  v_prev_sub text := current_setting('request.jwt.claim.sub', true);
  v_prev_claims text := current_setting('request.jwt.claims', true);
begin
  if jsonb_typeof(p_batch) is distinct from 'array' then
    raise exception 'p_batch must be a JSON array' using errcode = '22023';
  end if;

  -- A canonical order — account, then the time the edge accepted the message, then its id —
  -- applies one viewer's flushes in the order they were made. Counted totals do not depend on
  -- it; it keeps per-flush learning signals chronological. It does NOT make deliveries
  -- deadlock-free: two deliveries can still meet on a viewer's rate-limit row or the bridge's
  -- per-Short rows; such a message fails inside its own savepoint and is retried.
  for v_msg in
    select value from jsonb_array_elements(p_batch)
    order by value->>'uid', public.engagement_try_timestamptz(value->>'at'), value->>'id'
  loop
    v_seen := v_seen + 1;
    exit when v_seen > 100;
    -- Under PostgREST the statement has 8 s (role settings); stop STARTING messages once the
    -- budget is spent so what was done commits. The unanswered ones come back next delivery.
    exit when v_processed > 0 and clock_timestamp() - v_started > v_budget;
    v_processed := v_processed + 1;

    begin
      if jsonb_typeof(v_msg) is distinct from 'object'
         or v_msg->>'v' is distinct from '1'
         or v_msg->>'kind' is distinct from 'shorts.engagement'
         or coalesce(v_msg->>'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or coalesce(v_msg->>'uid', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or jsonb_typeof(v_msg->'items') is distinct from 'array' then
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

      -- The time the edge accepted the events: the day the counters land on AND the hour the
      -- budget is charged in. A timestamp outside a sane window falls back to now.
      v_at := public.engagement_try_timestamptz(v_msg->>'at');
      if v_at is null or v_at > now() + interval '1 hour' or v_at < now() - interval '14 days' then
        v_at := now();
      end if;
      v_day := (v_at at time zone 'UTC')::date;

      perform set_config('request.jwt.claim.sub', v_uid::text, true);
      perform set_config('request.jwt.claims',
        jsonb_build_object('sub', v_uid, 'role', 'authenticated')::text, true);

      v_msg_deltas := '{}'::jsonb;
      v_status := 'applied';
      v_bridge_sqlstate := null;
      -- One Short at most once per message (the edge refuses duplicates; the database does not
      -- rely on it), in a stable order.
      for v_item in
        select distinct on (value->>'short_id') value
          from jsonb_array_elements(v_msg->'items')
         order by value->>'short_id'
         limit 8
      loop
        continue when coalesce(v_item->>'short_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
        continue when jsonb_typeof(v_item->'events') is distinct from 'array'
                   or jsonb_array_length(v_item->'events') = 0;

        select * into v_short from public.shorts where id = (v_item->>'short_id')::uuid;
        continue when not found or not public.shorts_is_visible(v_short);

        -- The direct path's budget — one hit per Short watched, 600 an hour — charged to the
        -- hour the flush was accepted in, not the hour it is applied.
        if not public.shorts_check_rate_limit_at('short_events', 600, 3600, v_at) then
          v_status := 'rate_limited';
          exit;
        end if;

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
          -- Learning credit is best-effort; the counted facts above are not. Report it so a
          -- storm of bridge failures (a deadlock, a bug) is visible in the consumer's log.
          v_bridge_sqlstate := sqlstate;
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
      v_results := v_results || jsonb_build_array(
        jsonb_build_object('id', v_id, 'status', v_status)
        || case when v_bridge_sqlstate is null then '{}'::jsonb else jsonb_build_object('bridge_sqlstate', v_bridge_sqlstate) end);
    exception
      when data_exception or foreign_key_violation then
        -- Deterministic: a value that cannot be read (class 22) or an account deleted between
        -- the view and this delivery. Retrying cannot succeed; reported as skipped.
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'id', v_msg->>'id', 'status', 'skipped', 'sqlstate', sqlstate));
      when others then
        -- Including a deadlock (40P01) or a lock timeout (55P03) met by two deliveries: this
        -- message's savepoint is gone, the rest of the delivery goes on, the consumer retries it.
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'id', v_msg->>'id', 'status', 'failed', 'sqlstate', sqlstate));
    end;
  end loop;

  perform set_config('request.jwt.claim.sub', coalesce(v_prev_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_prev_claims, ''), true);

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

  return jsonb_build_object(
    'results', v_results,
    'processed', v_processed,
    'total', jsonb_array_length(p_batch),
    'elapsed_ms', round(extract(epoch from clock_timestamp() - v_started) * 1000)
  );
end;
$function$;

revoke all on function public.shorts_ingest_engagement_batch(jsonb, integer) from public, anon, authenticated;
grant execute on function public.shorts_ingest_engagement_batch(jsonb, integer) to service_role;

comment on function public.shorts_ingest_engagement_batch(jsonb, integer) is
  'Applies queued Shorts engagement messages (worker/events/consumer.ts): per-message savepoints, idempotent by (account, message id), one budget hit per Short charged in the acceptance hour, stops starting messages after p_budget_ms (default 4 s) and answers only for those processed — the consumer retries the rest. Shared counters are appended to short_counter_deltas. service_role only.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 3. The fold: small, deterministic, nothing else inside
-- ════════════════════════════════════════════════════════════════════════════════════════
create table if not exists public.shorts_rescore_pending (
  short_id uuid primary key references public.shorts(id) on delete cascade,
  queued_at timestamptz not null default now()
);
alter table public.shorts_rescore_pending enable row level security;
revoke all on table public.shorts_rescore_pending from public, anon, authenticated;
grant select, insert, delete on table public.shorts_rescore_pending to service_role;
comment on table public.shorts_rescore_pending is
  'Shorts whose impressions crossed a 25 stride in a fold and await shorts_recompute_score (shorts_rescore_pending_apply). Work list, not data: losing a row only delays a rescore. No client access.';

create or replace function public.shorts_fold_counter_deltas(p_limit integer default 2000)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 2000), 1), 20000);
  v_ids bigint[];
  v_rows integer := 0;
  v_shorts integer := 0;
  v_queued integer := 0;
  v_remaining integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.shorts_fold_counter_deltas')) then
    return jsonb_build_object('skipped', 'busy');
  end if;

  select coalesce(array_agg(id), '{}') into v_ids
    from (select id from public.short_counter_deltas order by id limit v_limit for update skip locked) p;
  v_rows := coalesce(array_length(v_ids, 1), 0);

  if v_rows > 0 then
    -- 1. The Shorts' own counters — first, as the direct path does, so the two never take the
    --    same two rows in opposite order. Crossing a 25-impression stride queues a rescore.
    with per_short as (
      select short_id, sum(impressions) as impressions, sum(views) as views,
             sum(unique_viewers) as unique_viewers, sum(watch_ms) as watch_ms,
             sum(completions) as completions, sum(shares) as shares, sum(follows) as follows,
             sum(negatives) as negatives
        from public.short_counter_deltas where id = any (v_ids) group by short_id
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
      returning s.id, ((s.impressions_count - p.impressions) / 25) < (s.impressions_count / 25) as crossed
    ), queued as (
      insert into public.shorts_rescore_pending (short_id)
      select id from upd where crossed
      on conflict (short_id) do nothing
      returning 1
    )
    select (select count(*) from upd), (select count(*) from queued) into v_shorts, v_queued;

    -- 2. The day rows.
    insert into public.short_daily_metrics as m
      (short_id, day, business_page_id, impressions, views, unique_viewers, watch_ms,
       completions, shares, follows, profile_visits, negatives)
    select d.short_id, d.day, (array_agg(d.business_page_id))[1],
           sum(d.impressions), sum(d.views), sum(d.unique_viewers), sum(d.watch_ms),
           sum(d.completions), sum(d.shares), sum(d.follows), sum(d.profile_visits), sum(d.negatives)
      from public.short_counter_deltas d
     where d.id = any (v_ids)
       -- A Short deleted since its viewers' events were queued has no row to count against.
       and exists (select 1 from public.shorts s where s.id = d.short_id)
     group by d.short_id, d.day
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

    -- 3. The deltas are now in the shared rows.
    delete from public.short_counter_deltas where id = any (v_ids);
  end if;

  -- How much is still pending, bounded (a count over a backlog table must not become a scan).
  select count(*) into v_remaining from (select 1 from public.short_counter_deltas limit v_limit) r;

  return jsonb_build_object(
    'rows', v_rows,
    'shorts', v_shorts,
    'rescore_queued', v_queued,
    'remaining_at_least', v_remaining
  );
end;
$function$;

revoke all on function public.shorts_fold_counter_deltas(integer) from public, anon, authenticated;
grant execute on function public.shorts_fold_counter_deltas(integer) to service_role;

comment on function public.shorts_fold_counter_deltas(integer) is
  'Folds up to p_limit (default 2 000, max 20 000) short_counter_deltas rows into shorts and short_daily_metrics — Shorts first, then day rows — and queues crossed Shorts for rescoring (shorts_rescore_pending). Reports remaining_at_least so the Worker loops until drained. No rescoring, no pruning inside. service_role only.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 4. Rescoring, in bounded calls of its own
-- ════════════════════════════════════════════════════════════════════════════════════════
create or replace function public.shorts_rescore_pending_apply(p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
  v_ids uuid[];
  v_id uuid;
  v_remaining integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.shorts_rescore_pending_apply')) then
    return jsonb_build_object('skipped', 'busy');
  end if;

  select coalesce(array_agg(short_id), '{}') into v_ids
    from (select short_id from public.shorts_rescore_pending order by queued_at, short_id limit v_limit for update skip locked) p;

  foreach v_id in array v_ids loop
    perform public.shorts_recompute_score(v_id);
  end loop;
  delete from public.shorts_rescore_pending where short_id = any (v_ids);

  select count(*) into v_remaining from (select 1 from public.shorts_rescore_pending limit v_limit) r;
  return jsonb_build_object('rescored', coalesce(array_length(v_ids, 1), 0), 'remaining_at_least', v_remaining);
end;
$function$;

revoke all on function public.shorts_rescore_pending_apply(integer) from public, anon, authenticated;
grant execute on function public.shorts_rescore_pending_apply(integer) to service_role;

comment on function public.shorts_rescore_pending_apply(integer) is
  'Rescores up to p_limit (default 200) Shorts queued by the fold (shorts_recompute_score each) and removes them from shorts_rescore_pending. Called by the Worker cron after the fold, in a loop. service_role only.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 5. Pruning, in chunks, in calls of its own
-- ════════════════════════════════════════════════════════════════════════════════════════
create or replace function public.engagement_prune(p_limit integer default 20000)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20000), 1), 50000);
  v_receipts integer := 0;
  v_windows integer := 0;
  v_remaining integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.engagement_prune')) then
    return jsonb_build_object('skipped', 'busy');
  end if;

  -- Receipts only have to outlive redelivery and dead-letter replay: 7 days, and the queues
  -- are created with a retention of at most 7 days (see the header).
  with old as (
    select user_id, event_id from public.engagement_ingest_receipts
     where received_at < now() - interval '7 days'
     limit v_limit
  )
  delete from public.engagement_ingest_receipts r
   using old where r.user_id = old.user_id and r.event_id = old.event_id;
  get diagnostics v_receipts = row_count;

  -- Rate-limit windows older than two days (what shorts_check_rate_limit used to delete
  -- opportunistically, unbounded, from inside the hot path).
  with old as (
    select user_id, bucket, window_start from public.shorts_rate_limits
     where window_start < now() - interval '2 days'
     limit v_limit
  )
  delete from public.shorts_rate_limits l
   using old where l.user_id = old.user_id and l.bucket = old.bucket and l.window_start = old.window_start;
  get diagnostics v_windows = row_count;

  select count(*) into v_remaining
    from (select 1 from public.engagement_ingest_receipts where received_at < now() - interval '7 days' limit v_limit) r;

  return jsonb_build_object('receipts_pruned', v_receipts, 'rate_limit_windows_pruned', v_windows, 'receipts_remaining_at_least', v_remaining);
end;
$function$;

revoke all on function public.engagement_prune(integer) from public, anon, authenticated;
grant execute on function public.engagement_prune(integer) to service_role;

comment on function public.engagement_prune(integer) is
  'Deletes up to p_limit (default 20 000) engagement receipts older than 7 days and as many rate-limit windows older than 2 days; reports what is still pending so the Worker loops. Called by the Worker cron after the fold. service_role only.';

-- PostgREST picks the new signatures up without a restart.
notify pgrst, 'reload schema';
