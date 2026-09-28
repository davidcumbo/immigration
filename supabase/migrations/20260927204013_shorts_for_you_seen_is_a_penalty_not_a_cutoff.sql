-- =====================================================================================
-- Shorts "Para ti": a feed that empties itself is not a feed.
--
-- shorts_for_you_feed removed from the running every short the viewer had completed OR
-- merely had two impressions of. An impression is recorded when a card comes NEAR the
-- viewport (ShortPlayer pushes it on `isNear`, not on play), so scrolling past something
-- twice -- without ever watching it -- burned it permanently for that viewer.
--
-- Measured on production immediately before this migration, for the owner's own account:
--   28 eligible shorts, 21 removed by that filter, 7 survivors, 4 rows actually returned
--   (the per-page diversity cap takes 7 to 4). 13 of the 21 were removed ONLY for having
--   been seen twice -- not completed, not reported, not marked uninteresting.
-- The page therefore showed "Ainda nao ha Shorts para mostrar" while 28 shorts were
-- published, approved and public. shorts_browse_feed has no such filter, which is why the
-- same content stayed visible the whole time in the search page's grid.
--
-- This keeps the explicit rejections (not_interested, reported) as hard exclusions and
-- turns "seen" into a graded ranking penalty. Unseen content still leads; once it runs
-- out the feed re-shows the best of what was already seen rather than going blank.
--
-- After, for the same account: 8 rows, ordered 4 never-seen (0.360 .. 0.354), then seen
-- but unfinished (-3.94, -4.58), then completed (-13.23, -14.46). The client's existing
-- loop-restart (ShortsFeed clears its exclude list and re-asks) only ever worked on paper
-- before this: the second attempt hit the same permanent server-side exclusion and also
-- returned nothing, so the feed declared itself exhausted.
--
-- Patched from the LIVE pg_get_functiondef rather than a repo copy (which has drifted),
-- in the same idiom 20260912092603_search_short_poster_path.sql already uses here.
-- =====================================================================================

DO $patch$
DECLARE
  v_def text;
  v_old_filter CONSTANT text :=
    'AND (sig.not_interested OR sig.reported OR sig.completed OR sig.impressions >= 2)';
  v_new_filter CONSTANT text :=
    'AND (sig.not_interested OR sig.reported)';
  v_old_tail CONSTANT text := E'            ELSE -0.25\n          END\n      )::numeric AS feed_score';
  v_new_tail CONSTANT text := E'            ELSE -0.25\n          END\n'
    || E'        -- Already seen: a demotion, not a deletion. Graded, so the ordering inside\n'
    || E'        -- the "seen" group stays meaningful (fewer impressions first, completed\n'
    || E'        -- last), and large enough that anything unseen outranks anything seen while\n'
    || E'        -- unseen content exists. Both knobs are config: raising penalty_seen_completed\n'
    || E'        -- far enough reproduces the old hard cutoff, setting both to 0 disables it.\n'
    || E'        - LEAST(COALESCE((SELECT sg.impressions FROM public.short_user_signals sg\n'
    || E'                           WHERE sg.short_id = c.id AND sg.user_id = v_uid), 0), 20)\n'
    || E'          * COALESCE((r->>''penalty_seen_impression'')::numeric, 0.6)\n'
    || E'        - CASE WHEN EXISTS (SELECT 1 FROM public.short_user_signals sg\n'
    || E'                             WHERE sg.short_id = c.id AND sg.user_id = v_uid\n'
    || E'                               AND sg.completed)\n'
    || E'               THEN COALESCE((r->>''penalty_seen_completed'')::numeric, 6) ELSE 0 END\n'
    || E'      )::numeric AS feed_score';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'shorts_for_you_feed'
     AND pg_get_function_identity_arguments(p.oid) = 'p_limit integer, p_exclude uuid[]';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'shorts_for_you_feed(integer, uuid[]) not found - cannot patch';
  END IF;
  IF position(v_old_filter IN v_def) = 0 THEN
    RAISE EXCEPTION 'eligibility filter not found in the live definition, refusing a no-op patch';
  END IF;
  IF position(v_old_tail IN v_def) = 0 THEN
    RAISE EXCEPTION 'score tail not found in the live definition, refusing a partial patch';
  END IF;

  v_def := replace(v_def, v_old_filter, v_new_filter);
  v_def := replace(v_def, v_old_tail, v_new_tail);
  EXECUTE v_def;
END;
$patch$;

DO $verify$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'shorts_for_you_feed'
       AND p.prosrc LIKE '%sig.impressions >= 2%'
  ) THEN
    RAISE EXCEPTION 'the impressions>=2 cutoff is still there';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'shorts_for_you_feed'
       AND p.prosrc LIKE '%penalty_seen_completed%'
  ) THEN
    RAISE EXCEPTION 'the already-seen penalty did not land';
  END IF;
END;
$verify$;

NOTIFY pgrst, 'reload schema';
