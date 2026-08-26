-- The upload pipeline calls shorts_attach_media TWICE for the same short: once from
-- handleShortsUploadComplete right after assembly (video_path only, which flips status to
-- 'ready'), and again moments later from handleShortsPoster once the client has captured
-- and uploaded a poster frame. The second call always re-sent the same deterministic
-- video_path, but the status guard only accepted quarantined/validating/processing — by
-- the time the poster call landed, status was already 'ready', so it was rejected with
-- S0012 on every single upload. The poster object still lands in R2 (the Worker writes it
-- before calling this RPC), but shorts.poster_path stays NULL forever, so playback tokens
-- resolve no poster/thumbnail and the Studio/feed grids fall back to a blank placeholder.
--
-- Fix: also accept 'ready'. This is safe to allow — the call re-attaches the SAME
-- deterministic video_path (finalKeyFor(shortId) is a pure function of the id), so it
-- cannot regress or redirect an already-attached video; it only ever adds the poster.
CREATE OR REPLACE FUNCTION public.shorts_attach_media(
  p_short_id uuid,
  p_video_path text,
  p_poster_path text DEFAULT NULL,
  p_thumbnail_path text DEFAULT NULL,
  p_master_manifest_path text DEFAULT NULL,
  p_processed_size_bytes bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_short public.shorts;
  v_prefix text;
BEGIN
  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Short not found.' USING ERRCODE = '42501'; END IF;
  IF NOT public.shorts_can_manage_page(v_short.business_page_id) THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;
  IF v_short.status NOT IN ('quarantined', 'validating', 'processing', 'ready') THEN
    RAISE EXCEPTION 'Short is not in a state that accepts media.' USING ERRCODE = 'S0012';
  END IF;

  -- Object-key manipulation guard: every final path must live under this short's own
  -- namespace. Without it, a caller could attach a path belonging to another short.
  v_prefix := format('shorts/final/%s/', p_short_id);
  IF p_video_path IS NULL OR left(p_video_path, length(v_prefix)) <> v_prefix THEN
    RAISE EXCEPTION 'Invalid media path.' USING ERRCODE = 'S0015';
  END IF;
  IF p_master_manifest_path IS NOT NULL AND left(p_master_manifest_path, length(v_prefix)) <> v_prefix THEN
    RAISE EXCEPTION 'Invalid manifest path.' USING ERRCODE = 'S0015';
  END IF;
  IF p_poster_path IS NOT NULL
     AND left(p_poster_path, length(format('shorts/thumbnails/%s/', p_short_id)))
         <> format('shorts/thumbnails/%s/', p_short_id) THEN
    RAISE EXCEPTION 'Invalid poster path.' USING ERRCODE = 'S0015';
  END IF;
  IF p_thumbnail_path IS NOT NULL
     AND left(p_thumbnail_path, length(format('shorts/thumbnails/%s/', p_short_id)))
         <> format('shorts/thumbnails/%s/', p_short_id) THEN
    RAISE EXCEPTION 'Invalid thumbnail path.' USING ERRCODE = 'S0015';
  END IF;

  UPDATE public.shorts
     SET video_path = p_video_path,
         poster_path = COALESCE(p_poster_path, poster_path),
         thumbnail_path = COALESCE(p_thumbnail_path, thumbnail_path),
         master_manifest_path = COALESCE(p_master_manifest_path, master_manifest_path),
         playback_type = CASE WHEN p_master_manifest_path IS NOT NULL THEN 'hls' ELSE 'mp4' END,
         processed_size_bytes = COALESCE(p_processed_size_bytes, processed_size_bytes, source_size_bytes),
         status = 'ready'
   WHERE id = p_short_id;

  PERFORM public.shorts_audit('media_attached', p_short_id, v_short.business_page_id,
    v_short.status, 'ready', '{}'::jsonb);

  RETURN jsonb_build_object('success', true, 'status', 'ready',
    'purge_key', CASE WHEN v_short.video_path <> p_video_path THEN v_short.video_path END);
END;
$function$;

NOTIFY pgrst, 'reload schema';
