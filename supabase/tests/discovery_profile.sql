-- rec_discovery_profile — the Home Feed's discovery mix read (migration 20261009100000).
-- Runs inside one transaction that is rolled back; ends with the PASSED notice the runner greps.
-- Impersonates people the way PostgREST does (set local role authenticated + request.jwt.claims).
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-0000000000d2'),
  ('00000000-0000-0000-0000-0000000000d3');
insert into public.profiles (id, full_name) values
  ('00000000-0000-0000-0000-0000000000d1', 'Dina Leitora'),
  ('00000000-0000-0000-0000-0000000000d2', 'Edu Acompanhado'),
  ('00000000-0000-0000-0000-0000000000d3', 'Fátima Estranha');

-- Dina accompanies Edu (today) and belongs to one group (today); she follows one page, and
-- her week holds two clicks on suggestions, one dismissal and four impressions.
insert into public.user_follows (follower_id, followed_id, created_at) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2', now());
insert into public.group_members (group_id, user_id, joined_at) values
  ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000000d1', now()),
  ('00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-0000000000d1', now() - interval '40 days');
insert into public.business_followers (business_id, user_id) values
  ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-0000000000d1');
insert into public.path_signal_events (user_id, event_type, surface, created_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'recommendation_click', 'home_feed', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000d1', 'follow', 'people', now() - interval '2 days'),
  ('00000000-0000-0000-0000-0000000000d1', 'suggestion_dismiss', 'home_feed', now() - interval '3 days'),
  ('00000000-0000-0000-0000-0000000000d1', 'entity_impression', 'home_feed', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000d1', 'recommendation_impression', 'stories', now() - interval '2 days'),
  ('00000000-0000-0000-0000-0000000000d1', 'recommendation_impression', 'stories', now() - interval '4 days'),
  ('00000000-0000-0000-0000-0000000000d1', 'entity_impression', 'home_feed', now() - interval '5 days'),
  -- Outside the window, and on a surface that is not about discovery: neither counts.
  ('00000000-0000-0000-0000-0000000000d1', 'recommendation_click', 'home_feed', now() - interval '9 days'),
  ('00000000-0000-0000-0000-0000000000d1', 'recommendation_click', 'blog', now() - interval '1 day'),
  -- Somebody else's week must never leak into hers.
  ('00000000-0000-0000-0000-0000000000d3', 'suggestion_dismiss', 'home_feed', now() - interval '1 day');

-- ── 1. The answer, for the caller and nobody else ─────────────────────────────────────────
do $$
declare
  v jsonb;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
  v := public.rec_discovery_profile(date_trunc('day', now()), date_trunc('day', now()) + interval '1 day');

  if (v->>'accompanying')::int <> 1 then raise exception 'accompanying: %', v->>'accompanying'; end if;
  if (v->>'communities')::int <> 2 then raise exception 'communities: %', v->>'communities'; end if;
  if (v->>'added_today')::int <> 1 then raise exception 'added_today: %', v->>'added_today'; end if;
  if (v->>'joined_today')::int <> 1 then raise exception 'joined_today: %', v->>'joined_today'; end if;
  -- Two positives (a click and a follow), one dismissal, four impressions: the event outside
  -- the 7 days and the one on the blog are excluded, and so is the other person's dismissal.
  if (v->>'positives')::int <> 2 then raise exception 'positives: %', v->>'positives'; end if;
  if (v->>'negatives')::int <> 1 then raise exception 'negatives: %', v->>'negatives'; end if;
  if (v->>'exposures')::int <> 4 then raise exception 'exposures: %', v->>'exposures'; end if;
  if v->'followed_user_ids' <> jsonb_build_array('00000000-0000-0000-0000-0000000000d2') then
    raise exception 'followed_user_ids: %', v->'followed_user_ids';
  end if;
  if v->'followed_business_ids' <> jsonb_build_array('00000000-0000-0000-0000-00000000f001') then
    raise exception 'followed_business_ids: %', v->'followed_business_ids';
  end if;
  -- No community id list: the count is what the cadence reads, and shipping 100 uuids the
  -- client never looks at is payload for nothing.
  if v ? 'community_ids' then
    raise exception 'community_ids is back in the payload';
  end if;

  -- The same function, a different caller: her graph is not in his answer.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', true);
  v := public.rec_discovery_profile(date_trunc('day', now()), date_trunc('day', now()) + interval '1 day');
  if (v->>'accompanying')::int <> 0 then raise exception 'another caller saw %', v->>'accompanying'; end if;
  if jsonb_array_length(v->'followed_user_ids') <> 0 then raise exception 'another caller saw her follows'; end if;
  if (v->>'negatives')::int <> 1 then raise exception 'his own week should hold one dismissal'; end if;
  reset role;
end $$;

-- ── 2. The day window is a frequency input, never an authorization decision ───────────────
do $$
declare
  v jsonb;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);

  -- Missing, inverted and implausibly wide windows all fall back to the last 24 hours rather
  -- than failing the feed's one read.
  v := public.rec_discovery_profile(null, null);
  if (v->>'added_today')::int <> 1 then raise exception 'no window: %', v->>'added_today'; end if;
  v := public.rec_discovery_profile(now(), now() - interval '1 day');
  if (v->>'added_today')::int <> 1 then raise exception 'inverted window: %', v->>'added_today'; end if;
  v := public.rec_discovery_profile(now() - interval '90 days', now());
  if (v->>'added_today')::int <> 1 then raise exception 'wide window: %', v->>'added_today'; end if;

  -- A window the reader's timezone genuinely produces: yesterday holds neither.
  v := public.rec_discovery_profile(date_trunc('day', now()) - interval '1 day', date_trunc('day', now()));
  if (v->>'added_today')::int <> 0 then raise exception 'yesterday: %', v->>'added_today'; end if;
  if (v->>'joined_today')::int <> 0 then raise exception 'yesterday joined: %', v->>'joined_today'; end if;
  reset role;
end $$;

-- ── 3. Nobody anonymous, and nothing recorded ─────────────────────────────────────────────
do $$
declare
  v_can boolean;
begin
  set local role anon;
  begin
    perform public.rec_discovery_profile(null, null);
    raise exception 'anon could call rec_discovery_profile';
  exception when insufficient_privilege then null; end;
  reset role;

  select has_function_privilege('anon', 'public.rec_discovery_profile(timestamptz, timestamptz)', 'execute')
    into v_can;
  if v_can then raise exception 'anon holds EXECUTE on rec_discovery_profile'; end if;
  select has_function_privilege('authenticated', 'public.rec_discovery_profile(timestamptz, timestamptz)', 'execute')
    into v_can;
  if not v_can then raise exception 'authenticated lost EXECUTE on rec_discovery_profile'; end if;

  -- Asking for a profile must not write anything: unlike rec_recommend, it records no
  -- exposure, so it is STABLE and can be read as often as the feed needs.
  if (select provolatile from pg_proc where oid = 'public.rec_discovery_profile(timestamptz, timestamptz)'::regprocedure) <> 's' then
    raise exception 'rec_discovery_profile is not STABLE';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.rec_discovery_profile(timestamptz, timestamptz)'::regprocedure) is not true then
    raise exception 'rec_discovery_profile is not SECURITY DEFINER';
  end if;
end $$;

-- ── 4. A caller with no session is refused, not answered with somebody's data ─────────────
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.rec_discovery_profile(null, null);
    raise exception 'a session-less caller was answered';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;

-- ── 5. The id lists are capped ────────────────────────────────────────────────────────────
do $$
declare
  v jsonb;
begin
  -- 520 more people for Dina to accompany: the answer carries 500 of them, newest first.
  insert into auth.users (id) select gen_random_uuid() from generate_series(1, 520);
  insert into public.profiles (id) select id from auth.users
   where id not in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d3')
     and id not in (select followed_id from public.user_follows);
  insert into public.user_follows (follower_id, followed_id, created_at)
  select '00000000-0000-0000-0000-0000000000d1', p.id, now() - (row_number() over (order by p.id)) * interval '1 minute'
    from public.profiles p
   where p.id <> '00000000-0000-0000-0000-0000000000d1'
     and p.id not in (select followed_id from public.user_follows where follower_id = '00000000-0000-0000-0000-0000000000d1');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
  v := public.rec_discovery_profile(null, null);
  if jsonb_array_length(v->'followed_user_ids') <> 500 then
    raise exception 'followed_user_ids was not capped: %', jsonb_array_length(v->'followed_user_ids');
  end if;
  -- The count is the real one even though the list is a window of it.
  if (v->>'accompanying')::int < 500 then raise exception 'accompanying: %', v->>'accompanying'; end if;
  reset role;
end $$;

-- ── 6. The week's record is bounded, so one heavy reader cannot make the feed expensive ──
do $$
declare
  v jsonb;
begin
  -- Fátima has a heavy hour: 2100 impressions just now, and one click six days ago. The
  -- budget reads ratios, so it is answered from the most recent 2000 events — the click and
  -- her earlier dismissal are older than all of them and fall outside the window the cap
  -- leaves. What matters is that the work per call has a ceiling at all.
  insert into public.path_signal_events (user_id, event_type, surface, created_at)
  select '00000000-0000-0000-0000-0000000000d3', 'entity_impression', 'home_feed', now() - interval '1 hour'
    from generate_series(1, 2100);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', true);
  v := public.rec_discovery_profile(null, null);
  if (v->>'exposures')::int <> 2000 then
    raise exception 'exposures were not capped at 2000: %', v->>'exposures';
  end if;
  if (v->>'positives')::int <> 0 then
    raise exception 'an event beyond the cap was counted: positives %', v->>'positives';
  end if;
  if (v->>'negatives')::int <> 0 then
    raise exception 'an event beyond the cap was counted: negatives %', v->>'negatives';
  end if;
  reset role;
end $$;

do $$ begin raise notice 'ALL DISCOVERY PROFILE TESTS PASSED'; end $$;

rollback;
