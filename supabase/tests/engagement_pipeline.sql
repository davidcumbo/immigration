-- Shorts engagement pipeline (migration 20261007100000).
--
-- What this proves:
--   1. The direct path is unchanged: the previous shorts_record_engagement (extracted verbatim
--      from 20260906090200 as shorts_record_engagement_v0) and the new one leave identical
--      state behind for the same calls — counters, day rows, viewer rows, raw events, the
--      recommendation bridge's arguments and the rescoring.
--   2. The queued path counts the same: the same events delivered as queue messages and then
--      folded reach the same counters, day rows and viewer rows as the direct path, without a
--      single raw event row and without touching the shared rows before the fold.
--   3. Delivery is idempotent, poison is contained per message, the viewer identity is restored,
--      and only service_role can reach the new functions and tables.
--
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_engagement_db_tests.sh).

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;
-- Production sessions run in UTC; the day a counter lands on depends on it.
set local timezone = 'UTC';

create function pg_temp.act(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else jsonb_build_object('sub', p_user, 'role', 'authenticated')::text end, true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern; end if;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- Fixtures: an owner, a page, six viewers, and one Short per "world" (a world is one copy of
-- the same story played through a different implementation).
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  n text;
  v uuid;
  v_page uuid := gen_random_uuid();
begin
  foreach n in array array['OWNER', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '@engagement-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'User ' || n);
  end loop;
  perform set_config('test.PAGE', v_page::text, false);
  insert into public.business_profiles (id, owner_id, name) values (v_page, current_setting('test.OWNER')::uuid, 'Page');

  -- A..D: public Shorts (direct v0, direct new, direct new again, queued).
  -- AF..DF: followers-only twins. V6 follows the page; V1 does not.
  foreach n in array array['A', 'B', 'C', 'D', 'AF', 'BF', 'CF', 'DF'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into public.shorts (id, business_page_id, author_user_id, status, moderation_status, visibility, duration_seconds, published_at)
    values (v, v_page, current_setting('test.OWNER')::uuid, 'published', 'approved',
            case when n like '%F' then 'followers' else 'public' end, 20, now());
  end loop;
  insert into public.business_followers (business_id, user_id) values (v_page, current_setting('test.V6')::uuid);
end $$;

-- The story: every rule the counting depends on, in order. Each entry is one flush. It holds no
-- first-time-only signal repeated INSIDE one flush — that case changed on purpose
-- (20261007100500) and has its own section below.
create function pg_temp.story() returns table (n integer, viewer text, surface text, events jsonb) language sql as $$
  values
    (1,  'V1', 'for_you', '[{"type":"impression"}]'::jsonb),
    (2,  'V1', 'for_you', '[{"type":"view","watch_ms":1500}]'),                         -- too short to be a view
    (3,  'V1', 'for_you', '[{"type":"view","watch_ms":2500},{"type":"watch","watch_ms":2500,"percent":12}]'),
    (4,  'V1', 'for_you', '[{"type":"view","watch_ms":5000}]'),                         -- same viewer within 24 h
    (5,  'V1', 'for_you', '[{"type":"watch","watch_ms":4000,"percent":20},{"type":"watch","watch_ms":3000,"percent":15},{"type":"replayed"},{"type":"replayed"}]'),
    (6,  'V1', 'for_you', '[{"type":"completed"}]'),
    (7,  'V1', 'following', '[{"type":"shared"},{"type":"profile_visit"},{"type":"followed"},{"type":"not_interested"},{"type":"bogus"},{"type":"skipped"}]'),
    (8,  'V2', 'nonsense', (select jsonb_agg('{"type":"impression"}'::jsonb) from generate_series(1, 30))),  -- only 25 count; surface coerced
    (9,  'V3', 'page', '[{"type":"impression"},{"type":"view","watch_ms":900001,"percent":250}]'),  -- clamps
    (10, 'V4', 'direct', '[{"type":"shared"}]'),
    (11, 'V2', 'for_you', '[{"type":"impression"},{"type":"view","watch_ms":3000}]'),
    (12, 'V1', 'for_you', '[{"type":"completed"},{"type":"shared"}]')                  -- already counted for V1: no change
$$;

-- One world's state, with every account replaced by its fixture name and every clock by a flag,
-- so two worlds that saw the same story compare equal.
create function pg_temp.snapshot(p_short uuid, p_with_ranking boolean, p_with_raw boolean) returns jsonb language sql as $$
  select jsonb_build_object(
    'counters', (select jsonb_build_object(
        'impressions', impressions_count, 'views', views_count, 'unique', unique_viewers_count,
        'completions', completions_count, 'shares', shares_count, 'follows', follows_from_short_count,
        'negatives', negative_signals_count, 'watch_ms', total_watch_ms)
      || case when p_with_ranking then jsonb_build_object(
        'quality', quality_score, 'ranking', ranking_score, 'stage', exploration_stage, 'scored', scored_at is not null)
      else '{}'::jsonb end
      from public.shorts where id = p_short),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object(
        'day_is_today', day = current_date, 'impressions', impressions, 'views', views, 'unique', unique_viewers,
        'watch_ms', watch_ms, 'completions', completions, 'shares', shares, 'follows', follows,
        'profile_visits', profile_visits, 'negatives', negatives) order by day), '[]'::jsonb)
      from public.short_daily_metrics where short_id = p_short),
    'viewers', (select coalesce(jsonb_object_agg(f.name, jsonb_build_object(
        'impressions', s.impressions, 'max_watch_ms', s.max_watch_ms, 'max_percent', s.max_percent,
        'replays', s.replays, 'counted', s.counted_view_at is not null, 'completed', s.completed,
        'shared', s.shared, 'visited', s.visited_page, 'followed', s.followed_after_view,
        'not_interested', s.not_interested)), '{}'::jsonb)
      from public.short_user_signals s
      join (select unnest(array['V1','V2','V3','V4','V5','V6']) as name) f on pg_temp.id(f.name) = s.user_id
      where s.short_id = p_short),
    'raw', case when p_with_raw then (select coalesce(jsonb_agg(jsonb_build_object(
        'type', event_type, 'watch', watch_ms, 'percent', percent_watched, 'surface', surface) order by id), '[]'::jsonb)
      from public.short_view_events where short_id = p_short) else null end,
    -- What the recommendation bridge was credited with, per viewer, as totals: the queued path
    -- may apply one viewer's flushes in a different order than they were sent (deliveries can
    -- be retried), which moves a gain between calls but never changes the sum.
    'bridge', (select coalesce(jsonb_object_agg(name, totals), '{}'::jsonb) from (
        select f.name, jsonb_build_object(
          'gain', sum(c.percent_gain), 'completions', sum(c.completions), 'replays', sum(c.replays),
          'shares', sum(c.shares), 'follows', sum(c.follows), 'visits', sum(c.profile_visits),
          'negatives', sum(c.negatives)) as totals
        from public.rec_bridge_calls c
        join (select unnest(array['V1','V2','V3','V4','V5','V6']) as name) f on pg_temp.id(f.name) = c.user_id
        where c.short_id = p_short
        group by f.name) t)
  );
$$;

-- Plays the story against one Short through one direct-path function, as each viewer, under
-- the authenticated role (as PostgREST would).
create function pg_temp.play_direct(p_fn text, p_short uuid) returns void language plpgsql as $$
declare
  r record;
begin
  for r in select * from pg_temp.story() order by n loop
    perform pg_temp.act(pg_temp.id(r.viewer));
    execute format('set local role authenticated');
    execute format('select %s(%L::uuid, %L::jsonb, %L)', p_fn, p_short, r.events, r.surface);
    execute 'reset role';
  end loop;
  perform pg_temp.act(null);
end $$;

-- The same story as queue messages (one per flush), in deliveries of `p_per_delivery`.
create function pg_temp.story_messages(p_short uuid) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object(
    'v', 1, 'kind', 'shorts.engagement',
    'id', md5(p_short::text || ':' || n)::uuid,
    'uid', pg_temp.id(viewer),
    -- The Worker stamps each flush when it accepts it; one second apart, in story order.
    'at', to_char((now() - make_interval(secs => 60 - n)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'items', jsonb_build_array(jsonb_build_object('short_id', p_short, 'surface', surface, 'events', events))
  ) order by n)
  from pg_temp.story();
$$;

create function pg_temp.deliver(p_batch jsonb) returns jsonb language plpgsql as $$
declare
  v_out jsonb;
begin
  execute 'set local role service_role';
  v_out := public.shorts_ingest_engagement_batch(p_batch);
  execute 'reset role';
  return v_out;
end $$;

create function pg_temp.fold() returns jsonb language plpgsql as $$
declare
  v_out jsonb;
begin
  execute 'set local role service_role';
  v_out := public.shorts_fold_counter_deltas(100000);
  execute 'reset role';
  return v_out;
end $$;

create function pg_temp.statuses(p_out jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(status, cnt), '{}'::jsonb)
    from (select r->>'status' as status, count(*) as cnt from jsonb_array_elements(p_out->'results') r group by 1) t;
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 0. Reach: nothing new is callable or readable by a client role
-- ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check(not has_function_privilege('authenticated', 'public.shorts_ingest_engagement_batch(jsonb)', 'EXECUTE'), 'authenticated cannot run the batch');
select pg_temp.check(not has_function_privilege('anon', 'public.shorts_ingest_engagement_batch(jsonb)', 'EXECUTE'), 'anon cannot run the batch');
select pg_temp.check(has_function_privilege('service_role', 'public.shorts_ingest_engagement_batch(jsonb)', 'EXECUTE'), 'service_role runs the batch');
select pg_temp.check(not has_function_privilege('authenticated', 'public.shorts_fold_counter_deltas(integer)', 'EXECUTE'), 'authenticated cannot fold');
select pg_temp.check(not has_function_privilege('anon', 'public.shorts_fold_counter_deltas(integer)', 'EXECUTE'), 'anon cannot fold');
select pg_temp.check(has_function_privilege('service_role', 'public.shorts_fold_counter_deltas(integer)', 'EXECUTE'), 'service_role folds');
select pg_temp.check(not has_function_privilege('authenticated', 'public.shorts_engagement_apply(uuid, public.shorts, jsonb, text, boolean)', 'EXECUTE'), 'authenticated cannot reach the shared step');
select pg_temp.check(not has_function_privilege('anon', 'public.shorts_engagement_apply(uuid, public.shorts, jsonb, text, boolean)', 'EXECUTE'), 'anon cannot reach the shared step');
select pg_temp.check(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace, lateral aclexplode(p.proacl) acl
     where n.nspname = 'public'
       and p.proname in ('shorts_ingest_engagement_batch', 'shorts_fold_counter_deltas', 'shorts_engagement_apply')
       and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'),
  'PUBLIC holds no EXECUTE on the new functions');
select pg_temp.check(
  (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('engagement_ingest_receipts', 'short_counter_deltas')),
  'both new tables have RLS enabled');
select pg_temp.check(
  not exists (select 1 from information_schema.role_table_grants
               where table_schema = 'public' and table_name in ('engagement_ingest_receipts', 'short_counter_deltas')
                 and grantee in ('anon', 'authenticated', 'PUBLIC')),
  'client roles hold no privilege on the new tables');
select pg_temp.check(
  (select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'shorts_record_engagement'),
  'the direct path is still SECURITY DEFINER');
select pg_temp.check(
  has_function_privilege('authenticated', 'public.shorts_record_engagement(uuid, jsonb, text)', 'EXECUTE'),
  'authenticated can still call the direct path');

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 1. The direct path is unchanged
-- ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.play_direct('public.shorts_record_engagement_v0', pg_temp.id('A'));
select pg_temp.play_direct('public.shorts_record_engagement', pg_temp.id('B'));

do $$
declare
  a jsonb := pg_temp.snapshot(pg_temp.id('A'), true, true);
  b jsonb := pg_temp.snapshot(pg_temp.id('B'), true, true);
begin
  if a is distinct from b then
    raise exception E'ASSERTION FAILED: previous and new direct paths diverge\n  previous: %\n  new:      %', a, b;
  end if;
end $$;

-- The story's own arithmetic, so a shared bug in both paths is still caught.
select pg_temp.check((pg_temp.snapshot(pg_temp.id('B'), false, false)->'counters') = jsonb_build_object(
    'impressions', 1 + 25 + 1 + 1, 'views', 1 + 1 + 1, 'unique', 3, 'completions', 1, 'shares', 2,
    'follows', 1, 'negatives', 1, 'watch_ms', 4000),
  'the story adds up: 28 impressions, 3 views by 3 viewers, watch time only grows, each first time once');
select pg_temp.check((select count(*) from public.short_view_events where short_id = pg_temp.id('B')) = 1 + 1 + 2 + 1 + 4 + 1 + 5 + 25 + 2 + 1 + 2 + 2,
  'the direct path still records each recognised event as a raw row');
select pg_temp.check((select ranking_score > 0 and scored_at is not null from public.shorts where id = pg_temp.id('B')),
  'crossing 25 impressions rescored the Short');

-- Followers-only: a non-follower is not counted, a follower is, in both implementations.
do $$
declare
  f text;
begin
  foreach f in array array['public.shorts_record_engagement_v0', 'public.shorts_record_engagement'] loop
    perform pg_temp.act(pg_temp.id('V1'));
    execute 'set local role authenticated';
    execute format('select %s(%L::uuid, %L::jsonb, %L)', f,
      case when f like '%_v0' then pg_temp.id('AF') else pg_temp.id('BF') end, '[{"type":"impression"}]', 'for_you');
    perform pg_temp.act(pg_temp.id('V6'));
    execute format('select %s(%L::uuid, %L::jsonb, %L)', f,
      case when f like '%_v0' then pg_temp.id('AF') else pg_temp.id('BF') end, '[{"type":"impression"}]', 'for_you');
    execute 'reset role';
  end loop;
  perform pg_temp.act(null);
end $$;
select pg_temp.check((select impressions_count from public.shorts where id = pg_temp.id('AF')) = 1
                 and (select impressions_count from public.shorts where id = pg_temp.id('BF')) = 1,
  'followers-only: only the follower counts, before and after');

-- Anonymous and empty calls change nothing; an exhausted budget is refused, in both.
select pg_temp.act(null);
select pg_temp.check(public.shorts_record_engagement(pg_temp.id('B'), '[{"type":"impression"}]', 'for_you')->>'skipped' = 'anonymous', 'anonymous is skipped');
select pg_temp.act(pg_temp.id('V3'));
select pg_temp.check(public.shorts_record_engagement(pg_temp.id('B'), '[]', 'for_you')->>'skipped' = 'empty', 'empty is skipped');
insert into public.shorts_rate_limits (user_id, bucket, window_start, hits)
values (pg_temp.id('V5'), 'short_events', to_timestamp(floor(extract(epoch from now()) / 3600) * 3600), 600)
on conflict (user_id, bucket, window_start) do update set hits = 600;
select pg_temp.act(pg_temp.id('V5'));
select pg_temp.expect_error($$select public.shorts_record_engagement_v0(current_setting('test.B')::uuid, '[{"type":"impression"}]', 'for_you')$$, 'Too many engagement events');
select pg_temp.expect_error($$select public.shorts_record_engagement(current_setting('test.B')::uuid, '[{"type":"impression"}]', 'for_you')$$, 'Too many engagement events');
select pg_temp.act(null);

-- ── 1b. The one deliberate change (20261007100500): a repeat inside one flush counts once ──
-- The previous function read "already done?" from the row as it was before the batch, so two
-- `completed` in one flush counted 2 while the same two in separate flushes counted 1.
do $$
declare
  a0 jsonb := pg_temp.snapshot(pg_temp.id('A'), false, false)->'counters';
  b0 jsonb := pg_temp.snapshot(pg_temp.id('B'), false, false)->'counters';
  a1 jsonb;
  b1 jsonb;
  repeated jsonb := '[{"type":"completed"},{"type":"completed"},{"type":"shared"},{"type":"shared"},{"type":"followed"},{"type":"followed"},{"type":"not_interested"},{"type":"not_interested"}]';
begin
  perform pg_temp.act(pg_temp.id('V6'));
  execute 'set local role authenticated';
  perform public.shorts_record_engagement_v0(pg_temp.id('A'), repeated, 'for_you');
  perform public.shorts_record_engagement(pg_temp.id('B'), repeated, 'for_you');
  execute 'reset role';
  perform pg_temp.act(null);
  a1 := pg_temp.snapshot(pg_temp.id('A'), false, false)->'counters';
  b1 := pg_temp.snapshot(pg_temp.id('B'), false, false)->'counters';
  perform pg_temp.check((a1->>'completions')::int - (a0->>'completions')::int = 2
                    and (a1->>'shares')::int - (a0->>'shares')::int = 2
                    and (a1->>'follows')::int - (a0->>'follows')::int = 2
                    and (a1->>'negatives')::int - (a0->>'negatives')::int = 2,
    'the previous function counted each repeat inside a flush (the bug)');
  perform pg_temp.check((b1->>'completions')::int - (b0->>'completions')::int = 1
                    and (b1->>'shares')::int - (b0->>'shares')::int = 1
                    and (b1->>'follows')::int - (b0->>'follows')::int = 1
                    and (b1->>'negatives')::int - (b0->>'negatives')::int = 1,
    'the new one counts each first-time signal once per viewer');
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 2. The queued path counts the same
-- ════════════════════════════════════════════════════════════════════════════════════════
-- World C: the story through the (new) direct path. World D: the same story as messages, in
-- deliveries of 4, then folded.
select pg_temp.play_direct('public.shorts_record_engagement', pg_temp.id('C'));

do $$
declare
  msgs jsonb := pg_temp.story_messages(pg_temp.id('D'));
  out1 jsonb;
  i integer := 0;
  before_counters jsonb := pg_temp.snapshot(pg_temp.id('D'), false, false)->'counters';
begin
  while i < jsonb_array_length(msgs) loop
    out1 := pg_temp.deliver((select jsonb_agg(m) from jsonb_array_elements(msgs) with ordinality as t(m, k) where k > i and k <= i + 4));
    perform pg_temp.check(pg_temp.statuses(out1) = jsonb_build_object('applied', least(4, jsonb_array_length(msgs) - i)),
      format('delivery %s: every message applied (%s)', i / 4 + 1, pg_temp.statuses(out1)));
    i := i + 4;
  end loop;
  perform pg_temp.check(pg_temp.snapshot(pg_temp.id('D'), false, false)->'counters' = before_counters,
    'nothing touched the shared counters before the fold');
  perform pg_temp.check((select count(*) from public.short_counter_deltas where short_id = pg_temp.id('D')) = 3,
    'one delta row per Short per delivery (3 deliveries)');
  perform pg_temp.check(auth.uid() is null, 'the batch restored the caller identity it found');
end $$;

select pg_temp.check((pg_temp.fold()->>'rows')::integer >= 3, 'the fold consumed the delta rows');
select pg_temp.check(not exists (select 1 from public.short_counter_deltas where short_id = pg_temp.id('D')), 'no delta left after the fold');

-- Rescore C once more on its final counters: the queued path rescored at fold time, so the
-- fresh score is what both must agree on.
select public.shorts_recompute_score(pg_temp.id('C'));
do $$
declare
  c jsonb := pg_temp.snapshot(pg_temp.id('C'), true, false);
  d jsonb := pg_temp.snapshot(pg_temp.id('D'), true, false);
begin
  if c is distinct from d then
    raise exception E'ASSERTION FAILED: queued path diverges from the direct path\n  direct: %\n  queued: %', c, d;
  end if;
end $$;
select pg_temp.check(not exists (select 1 from public.short_view_events where short_id = pg_temp.id('D')),
  'the queued path writes no raw event rows (they go to Analytics Engine)');

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 3. Idempotency, poison, followers-only and the day
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  msgs jsonb := pg_temp.story_messages(pg_temp.id('D'));
  counters jsonb := pg_temp.snapshot(pg_temp.id('D'), true, false);
  out1 jsonb;
begin
  out1 := pg_temp.deliver(msgs);
  perform pg_temp.check(pg_temp.statuses(out1) = jsonb_build_object('duplicate', jsonb_array_length(msgs)),
    'redelivering every message is answered "duplicate" for each');
  perform pg_temp.fold();
  perform pg_temp.check(pg_temp.snapshot(pg_temp.id('D'), true, false) = counters, 'a redelivery counts nothing twice');

  -- Two copies of one message in a single delivery.
  out1 := pg_temp.deliver(jsonb_build_array(
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', '00000000-0000-4000-8000-000000000001', 'uid', pg_temp.id('V4'), 'at', now(),
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('D'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb))),
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', '00000000-0000-4000-8000-000000000001', 'uid', pg_temp.id('V4'), 'at', now(),
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('D'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb)))));
  perform pg_temp.check(pg_temp.statuses(out1) = '{"applied":1,"duplicate":1}'::jsonb, 'a duplicate inside one delivery is caught too');
  perform pg_temp.fold();
  perform pg_temp.check((select impressions_count from public.shorts where id = pg_temp.id('D')) = (counters->'counters'->>'impressions')::bigint + 1,
    'and counted exactly once');
end $$;

do $$
declare
  out1 jsonb;
  ghost uuid := gen_random_uuid();
  imp_before bigint := (select impressions_count from public.shorts where id = pg_temp.id('D'));
begin
  out1 := pg_temp.deliver(jsonb_build_array(
    -- not a message at all
    '"garbage"'::jsonb,
    -- wrong version
    jsonb_build_object('v', 2, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', pg_temp.id('V1'), 'items', '[]'::jsonb),
    -- a deterministic data error inside an otherwise valid message
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', pg_temp.id('V3'), 'at', now(),
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('D'), 'surface', 'for_you', 'events', '[{"type":"watch","watch_ms":"abc"}]'::jsonb))),
    -- an account deleted since the view
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', ghost, 'at', now(),
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('D'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb))),
    -- a good one, which must not be lost because its neighbours were bad
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', pg_temp.id('V4'), 'at', now(),
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('D'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb)))));
  perform pg_temp.check(pg_temp.statuses(out1) = '{"applied":1,"skipped":4}'::jsonb,
    format('bad messages are skipped one by one, the good one applied (%s)', pg_temp.statuses(out1)));
  perform pg_temp.fold();
  perform pg_temp.check((select impressions_count from public.shorts where id = pg_temp.id('D')) = imp_before + 1, 'only the good message counted');
end $$;

do $$
declare
  out1 jsonb;
  rl_id uuid := gen_random_uuid();
begin
  -- V5's budget is exhausted (section 1): refused, receipt kept, nothing counted.
  out1 := pg_temp.deliver(jsonb_build_array(jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', rl_id, 'uid', pg_temp.id('V5'), 'at', now(),
    'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('D'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb)))));
  perform pg_temp.check(pg_temp.statuses(out1) = '{"rate_limited":1}'::jsonb, 'an exhausted budget is reported, not retried');
  perform pg_temp.check(exists (select 1 from public.engagement_ingest_receipts where event_id = rl_id), 'its receipt is kept, so a copy cannot spend the budget again');
  perform pg_temp.check(not exists (select 1 from public.short_user_signals where short_id = pg_temp.id('D') and user_id = pg_temp.id('V5')), 'and nothing was recorded for it');

  -- Followers-only through the queue: V1 (not a follower) is dropped, V6 (follower) counts.
  out1 := pg_temp.deliver(jsonb_build_array(
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', pg_temp.id('V1'), 'at', now(),
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('DF'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb))),
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', pg_temp.id('V6'), 'at', now(),
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('DF'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb)))));
  perform pg_temp.fold();
  perform pg_temp.check((select impressions_count from public.shorts where id = pg_temp.id('DF')) = 1, 'followers-only through the queue: only the follower counts');

  -- The day comes from when the edge accepted the events; nonsense falls back to today.
  out1 := pg_temp.deliver(jsonb_build_array(
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', pg_temp.id('V2'), 'at', now() - interval '1 day',
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('CF'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb))),
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', pg_temp.id('V3'), 'at', '1990-01-01T00:00:00Z',
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('CF'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb)))));
  update public.shorts set visibility = 'public' where id = pg_temp.id('CF');
  out1 := pg_temp.deliver(jsonb_build_array(
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', pg_temp.id('V2'), 'at', now() - interval '1 day',
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('CF'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb))),
    jsonb_build_object('v', 1, 'kind', 'shorts.engagement', 'id', gen_random_uuid(), 'uid', pg_temp.id('V3'), 'at', '1990-01-01T00:00:00Z',
      'items', jsonb_build_array(jsonb_build_object('short_id', pg_temp.id('CF'), 'surface', 'for_you', 'events', '[{"type":"impression"}]'::jsonb)))));
  perform pg_temp.fold();
  perform pg_temp.check((select impressions from public.short_daily_metrics where short_id = pg_temp.id('CF') and day = current_date - 1) = 1,
    'an event accepted yesterday lands on yesterday');
  perform pg_temp.check((select impressions from public.short_daily_metrics where short_id = pg_temp.id('CF') and day = current_date) = 1,
    'an implausible timestamp lands on today');
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 4. The fold: deleted Shorts, pruning, a second run
-- ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  gone uuid := gen_random_uuid();
  out1 jsonb;
begin
  insert into public.short_counter_deltas (short_id, day, business_page_id, impressions)
  values (gone, current_date, pg_temp.id('PAGE'), 5);
  insert into public.engagement_ingest_receipts (user_id, event_id, received_at)
  values (pg_temp.id('V1'), gen_random_uuid(), now() - interval '8 days'),
         (pg_temp.id('V1'), gen_random_uuid(), now() - interval '1 day');
  out1 := pg_temp.fold();
  perform pg_temp.check((out1->>'rows')::integer = 1 and (out1->>'shorts')::integer = 0, 'deltas for a Short that no longer exists are consumed and dropped');
  perform pg_temp.check((out1->>'receipts_pruned')::integer >= 1, 'receipts older than 7 days are pruned');
  perform pg_temp.check(not exists (select 1 from public.engagement_ingest_receipts where received_at < now() - interval '7 days'), 'no old receipt left');
  perform pg_temp.check(exists (select 1 from public.engagement_ingest_receipts where received_at > now() - interval '2 days'), 'recent receipts stay');
  out1 := pg_temp.fold();
  perform pg_temp.check((out1->>'rows')::integer = 0, 'a fold with nothing pending does nothing');
end $$;

-- A batch that is not an array is refused outright.
select pg_temp.expect_error($$select pg_temp.deliver('{}'::jsonb)$$, 'must be a JSON array');

do $$ begin raise notice 'ALL ENGAGEMENT PIPELINE TESTS PASSED'; end $$;
rollback;
