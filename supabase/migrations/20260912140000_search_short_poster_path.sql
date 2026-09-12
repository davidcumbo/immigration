-- =====================================================================================
-- Unified search, correction: expose the short's poster/video path for search's own grid.
--
-- Shorts posters are never a plain public URL on this platform — they are served through
-- a tokenized media route (`/shorts-media/<id>/<file>?exp=...&sig=...`), minted client-side
-- per viewer via shortsClient.ts's fetchPlaybackTokens(). search_hydrate_v1's short branch
-- returned `thumbnail: NULL` for exactly that reason: it cannot itself produce a usable
-- image URL, and must not try. But it also never exposed poster_path/video_path in `meta`,
-- so the frontend had no way to mint one either — a search result for a Short degraded to
-- the generic placeholder icon, indistinguishable from any other captionless result.
--
-- This adds posterPath/videoPath to the short branch's meta object only - not a URL, an
-- opaque R2 key, exactly what shortMediaUrl() already expects as input everywhere else
-- (ShortsGrid, BusinessShortsTab, ViralShortsRow). The frontend mints its own token the
-- same way those surfaces already do; nothing here bypasses the tokenized route.
-- =====================================================================================

DO $patch$
DECLARE
  v_def text;
  v_old CONSTANT text := E'jsonb_build_object(\'durationSeconds\', sh.duration_seconds)';
  v_new CONSTANT text := E'jsonb_build_object(\'durationSeconds\', sh.duration_seconds, \'posterPath\', sh.poster_path, \'videoPath\', sh.video_path)';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'search_hydrate_v1'
     AND pg_get_function_identity_arguments(p.oid) = 'p_candidates jsonb';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'search_hydrate_v1(jsonb) not found - cannot patch';
  END IF;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_hydrate_v1 does not contain the expected short-branch meta literal, refusing a no-op patch';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
END;
$patch$;

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname='public' AND p.proname='search_hydrate_v1'
       AND p.prosecdef = false
       AND p.prosrc LIKE '%''posterPath'', sh.poster_path, ''videoPath'', sh.video_path%'
  ) THEN
    RAISE EXCEPTION 'search_hydrate_v1 did not end up in the expected state';
  END IF;
END;
$verify$;

NOTIFY pgrst, 'reload schema';
