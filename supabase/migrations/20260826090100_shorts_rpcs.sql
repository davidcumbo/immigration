-- Shorts — server-owned mutations, feeds and ranking.
--
-- Every function here is SECURITY DEFINER with a pinned search_path and re-checks
-- authorization in its own body. That is deliberate: public.shorts has no INSERT/UPDATE/
-- DELETE policy at all, so these functions are the ONLY way the table changes. A client
-- that forges a business_page_id has nowhere to send it.
--
-- Nothing here is scheduled. The database runs on a free-tier instance where a
-- once-a-minute pg_cron job previously took the site down, so aggregation is amortised
-- inside the calls that already happen (see shorts_record_engagement) and cleanup is
-- driven opportunistically by the Worker.

-- ---------------------------------------------------------------------------
-- Rate limiting (database side).
-- ---------------------------------------------------------------------------
-- The Worker's Durable Object limiter covers the routes that pass through it. Engagement
-- and the lighter mutations go straight to PostgREST, so they need their own bounded
-- counter. Fixed windows are enough here: this is abuse control, not billing.
CREATE TABLE IF NOT EXISTS public.shorts_rate_limits (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, bucket, window_start)
);

CREATE INDEX IF NOT EXISTS shorts_rate_limits_window_idx ON public.shorts_rate_limits (window_start);

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.shorts_rate_limits FROM anon, authenticated;
REVOKE SELECT ON public.shorts_rate_limits FROM anon, authenticated;
ALTER TABLE public.shorts_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.shorts_check_rate_limit(
  p_bucket text,
  p_max integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_window timestamptz;
  v_hits integer;
BEGIN
  IF v_uid IS NULL THEN RETURN false; END IF;
  v_window := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);

  INSERT INTO public.shorts_rate_limits (user_id, bucket, window_start, hits)
  VALUES (v_uid, p_bucket, v_window, 1)
  ON CONFLICT (user_id, bucket, window_start)
  DO UPDATE SET hits = public.shorts_rate_limits.hits + 1
  RETURNING hits INTO v_hits;

  -- Opportunistic pruning, ~1 call in 200, so the table cannot grow without bound
  -- without needing a scheduled job.
  IF random() < 0.005 THEN
    DELETE FROM public.shorts_rate_limits WHERE window_start < now() - interval '2 days';
  END IF;

  RETURN v_hits <= p_max;
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Internal helpers.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_audit(
  p_action text,
  p_short_id uuid,
  p_business_page_id uuid,
  p_previous text,
  p_next text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  INSERT INTO public.short_audit_log
    (actor_id, action, short_id, business_page_id, previous_state, new_state, correlation_id, metadata)
  VALUES (
    auth.uid(), p_action, p_short_id, p_business_page_id, p_previous, p_next,
    nullif(p_metadata->>'correlation_id', ''), p_metadata - 'correlation_id'
  );
$function$;

REVOKE ALL ON FUNCTION public.shorts_audit(text, uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;

-- The single source of truth for "may this account start a Shorts upload right now".
-- Publishing authorization, page health, feature flags, per-page suspension and every
-- quota are checked here and nowhere else, so there is one place to audit and one place
-- to change. Raises rather than returning false, so no caller can forget to check.
CREATE OR REPLACE FUNCTION public.shorts_assert_can_publish(p_business_page_id uuid)
RETURNS public.shorts_settings
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_settings public.shorts_settings;
  v_page_settings public.short_page_settings;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings FROM public.shorts_settings WHERE id;

  IF NOT v_settings.shorts_enabled OR NOT v_settings.publishing_enabled THEN
    RAISE EXCEPTION 'Shorts publishing is currently disabled.' USING ERRCODE = 'S0001';
  END IF;

  -- A pending admin photo/GPS demand vetoes every write on this platform; Shorts also
  -- spend R2 storage, so they get the same veto.
  IF public.has_pending_compliance() THEN
    RAISE EXCEPTION 'Account locked pending required verification.' USING ERRCODE = 'S0002';
  END IF;

  IF NOT public.shorts_can_manage_page(p_business_page_id) THEN
    RAISE EXCEPTION 'Not authorized to publish for this business page.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_page_settings FROM public.short_page_settings
   WHERE business_page_id = p_business_page_id;

  IF FOUND AND v_page_settings.publishing_suspended THEN
    RAISE EXCEPTION 'Shorts publishing is suspended for this page.' USING ERRCODE = 'S0003';
  END IF;

  -- Apply the page override on top of the global default when one exists.
  IF FOUND AND v_page_settings.daily_upload_limit IS NOT NULL THEN
    v_settings.daily_upload_limit := v_page_settings.daily_upload_limit;
  END IF;
  IF FOUND AND v_page_settings.monthly_upload_limit IS NOT NULL THEN
    v_settings.monthly_upload_limit := v_page_settings.monthly_upload_limit;
  END IF;

  RETURN v_settings;
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_assert_can_publish(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Configuration + capability discovery for the client.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_get_config()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_settings public.shorts_settings;
  v_pages jsonb;
BEGIN
  SELECT * INTO v_settings FROM public.shorts_settings WHERE id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', bp.id,
    'name', COALESCE(bp.business_name, bp.name),
    'logo_url', bp.logo_url,
    'category', bp.category,
    'suspended', COALESCE(ps.publishing_suspended, false)
  ) ORDER BY COALESCE(bp.business_name, bp.name)), '[]'::jsonb)
  INTO v_pages
  FROM public.business_profiles bp
  LEFT JOIN public.short_page_settings ps ON ps.business_page_id = bp.id
  WHERE bp.status = 'active'
    AND (bp.deactivated_until IS NULL OR bp.deactivated_until <= now())
    AND (bp.owner_id = auth.uid() OR bp.id = auth.uid())
    AND auth.uid() IS NOT NULL;

  RETURN jsonb_build_object(
    'enabled', v_settings.shorts_enabled,
    'publishing_enabled', v_settings.publishing_enabled,
    'processing_enabled', v_settings.processing_enabled,
    'sponsored_enabled', v_settings.sponsored_enabled,
    'limits', jsonb_build_object(
      'max_duration_seconds', v_settings.max_duration_seconds,
      'max_source_bytes', v_settings.max_source_bytes,
      'max_width', v_settings.max_width,
      'max_height', v_settings.max_height,
      'max_frame_rate', v_settings.max_frame_rate,
      'caption_max_chars', v_settings.caption_max_chars,
      'upload_ttl_seconds', v_settings.upload_ttl_seconds
    ),
    -- The publish button exists only if this array is non-empty. A normal user always
    -- gets [], which is the entire "normal users cannot upload" rule on the client side;
    -- the server enforces it again on every call regardless.
    'publishable_pages', COALESCE(v_pages, '[]'::jsonb),
    'can_moderate', public.shorts_can_moderate()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_get_config() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shorts_get_config() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Upload lifecycle.
-- ---------------------------------------------------------------------------
-- Step 1: reserve a short + an upload session. Returns the server-chosen R2 key; the
-- client never proposes a storage path.
CREATE OR REPLACE FUNCTION public.shorts_begin_upload(
  p_business_page_id uuid,
  p_declared_size_bytes bigint,
  p_part_size_bytes integer DEFAULT 8388608,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_settings public.shorts_settings;
  v_existing public.short_uploads;
  v_short_id uuid;
  v_upload_id uuid;
  v_temp_key text;
  v_month date := date_trunc('month', now())::date;
  v_open integer;
  v_today integer;
  v_month_count integer;
  v_usage public.short_page_usage;
  v_storage bigint;
  v_parts integer;
BEGIN
  v_settings := public.shorts_assert_can_publish(p_business_page_id);

  IF NOT public.shorts_check_rate_limit('short_upload_init', 30, 3600) THEN
    RAISE EXCEPTION 'Too many upload attempts. Try again later.' USING ERRCODE = 'S0004';
  END IF;

  IF p_declared_size_bytes IS NULL OR p_declared_size_bytes <= 0
     OR p_declared_size_bytes > v_settings.max_source_bytes THEN
    RAISE EXCEPTION 'Video exceeds the maximum allowed size.' USING ERRCODE = 'S0005';
  END IF;

  -- Idempotent replay: a retried init after a dropped connection resumes the same
  -- session rather than minting a second short (and a second R2 object).
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.short_uploads
     WHERE user_id = auth.uid() AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_existing.status IN ('initialized', 'uploading') AND v_existing.upload_expires_at > now() THEN
        RETURN jsonb_build_object(
          'success', true, 'resumed', true,
          'upload_id', v_existing.id, 'short_id', v_existing.short_id,
          'temp_key', v_existing.r2_temp_key, 'multipart_id', v_existing.r2_multipart_id,
          'part_size_bytes', v_existing.part_size_bytes, 'parts_total', v_existing.parts_total,
          'parts', v_existing.parts, 'expires_at', v_existing.upload_expires_at
        );
      END IF;
      RAISE EXCEPTION 'This upload has already been finalized.' USING ERRCODE = 'S0006';
    END IF;
  END IF;

  -- Concurrency: bound how many sessions one page can hold open at once, so an attacker
  -- cannot reserve unbounded multipart uploads (each of which holds R2 storage).
  SELECT count(*) INTO v_open FROM public.short_uploads
   WHERE business_page_id = p_business_page_id
     AND status IN ('initialized', 'uploading')
     AND upload_expires_at > now();
  IF v_open >= v_settings.concurrent_upload_limit THEN
    RAISE EXCEPTION 'Too many uploads in progress for this page.' USING ERRCODE = 'S0007';
  END IF;

  SELECT count(*) INTO v_today FROM public.short_uploads
   WHERE business_page_id = p_business_page_id AND created_at >= now() - interval '1 day';
  IF v_today >= v_settings.daily_upload_limit THEN
    RAISE EXCEPTION 'Daily Shorts upload limit reached for this page.' USING ERRCODE = 'S0008';
  END IF;

  SELECT * INTO v_usage FROM public.short_page_usage
   WHERE business_page_id = p_business_page_id AND period_month = v_month;
  v_month_count := COALESCE(v_usage.uploads_started, 0);
  IF v_month_count >= v_settings.monthly_upload_limit THEN
    RAISE EXCEPTION 'Monthly Shorts upload limit reached for this page.' USING ERRCODE = 'S0009';
  END IF;
  IF COALESCE(v_usage.source_bytes, 0) + p_declared_size_bytes > v_settings.monthly_source_bytes_limit THEN
    RAISE EXCEPTION 'Monthly Shorts upload volume limit reached for this page.' USING ERRCODE = 'S0010';
  END IF;

  SELECT COALESCE(sum(COALESCE(processed_size_bytes, source_size_bytes, 0)), 0)
    INTO v_storage
    FROM public.shorts
   WHERE business_page_id = p_business_page_id AND deleted_at IS NULL;
  IF v_storage + p_declared_size_bytes > v_settings.total_storage_bytes_limit THEN
    RAISE EXCEPTION 'Storage quota reached for this page.' USING ERRCODE = 'S0011';
  END IF;

  -- Clamp the part size to a sane R2 multipart range (5 MiB minimum for every part but
  -- the last), regardless of what the client asked for.
  p_part_size_bytes := greatest(5242880, least(COALESCE(p_part_size_bytes, 8388608), 52428800));
  v_parts := greatest(1, ceil(p_declared_size_bytes::numeric / p_part_size_bytes)::integer);

  v_short_id := gen_random_uuid();
  v_upload_id := gen_random_uuid();
  -- Opaque, server-generated, namespaced by page for cleanup and ownership checks.
  v_temp_key := format('shorts/temp/%s/%s/source', p_business_page_id, v_upload_id);

  INSERT INTO public.shorts (id, business_page_id, author_user_id, status, source_size_bytes)
  VALUES (v_short_id, p_business_page_id, auth.uid(), 'initialized', NULL);

  INSERT INTO public.short_uploads (
    id, short_id, business_page_id, user_id, idempotency_key, r2_temp_key,
    status, declared_size_bytes, part_size_bytes, parts_total, upload_expires_at
  ) VALUES (
    v_upload_id, v_short_id, p_business_page_id, auth.uid(), p_idempotency_key, v_temp_key,
    'initialized', p_declared_size_bytes, p_part_size_bytes, v_parts,
    now() + make_interval(secs => v_settings.upload_ttl_seconds)
  );

  INSERT INTO public.short_page_usage (business_page_id, period_month, uploads_started)
  VALUES (p_business_page_id, v_month, 1)
  ON CONFLICT (business_page_id, period_month)
  DO UPDATE SET uploads_started = public.short_page_usage.uploads_started + 1, updated_at = now();

  PERFORM public.shorts_audit('upload_initialized', v_short_id, p_business_page_id, NULL, 'initialized',
    jsonb_build_object('declared_size_bytes', p_declared_size_bytes, 'parts_total', v_parts));

  RETURN jsonb_build_object(
    'success', true, 'resumed', false,
    'upload_id', v_upload_id, 'short_id', v_short_id, 'temp_key', v_temp_key,
    'part_size_bytes', p_part_size_bytes, 'parts_total', v_parts, 'parts', '[]'::jsonb,
    'expires_at', now() + make_interval(secs => v_settings.upload_ttl_seconds)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_begin_upload(uuid, bigint, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_begin_upload(uuid, bigint, integer, text) TO authenticated;

-- Step 2: record R2's multipart id, and each part receipt as it lands. Called by the
-- Worker with the caller's own token, so auth.uid() is still the uploading user.
CREATE OR REPLACE FUNCTION public.shorts_record_upload_progress(
  p_upload_id uuid,
  p_multipart_id text DEFAULT NULL,
  p_part_number integer DEFAULT NULL,
  p_etag text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_upload public.short_uploads;
  v_parts jsonb;
BEGIN
  SELECT * INTO v_upload FROM public.short_uploads WHERE id = p_upload_id FOR UPDATE;
  IF NOT FOUND OR v_upload.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Upload not found.' USING ERRCODE = '42501';
  END IF;
  IF v_upload.status NOT IN ('initialized', 'uploading') THEN
    RAISE EXCEPTION 'Upload is no longer accepting parts.' USING ERRCODE = 'S0012';
  END IF;
  IF v_upload.upload_expires_at <= now() THEN
    RAISE EXCEPTION 'Upload session expired.' USING ERRCODE = 'S0013';
  END IF;

  v_parts := v_upload.parts;

  IF p_part_number IS NOT NULL AND p_etag IS NOT NULL THEN
    IF p_part_number < 1 OR p_part_number > v_upload.parts_total THEN
      RAISE EXCEPTION 'Invalid part number.' USING ERRCODE = 'S0014';
    END IF;
    -- Replace rather than append: a retried part must not create a duplicate receipt.
    v_parts := (
      SELECT COALESCE(jsonb_agg(part ORDER BY (part->>'partNumber')::integer), '[]'::jsonb)
      FROM (
        SELECT part FROM jsonb_array_elements(v_parts) AS part
        WHERE (part->>'partNumber')::integer <> p_part_number
        UNION ALL
        SELECT jsonb_build_object('partNumber', p_part_number, 'etag', p_etag)
      ) merged
    );
  END IF;

  UPDATE public.short_uploads
     SET status = 'uploading',
         r2_multipart_id = COALESCE(p_multipart_id, r2_multipart_id),
         parts = v_parts,
         parts_completed = jsonb_array_length(v_parts),
         attempt_count = attempt_count + 1
   WHERE id = p_upload_id;

  UPDATE public.shorts SET status = 'uploading'
   WHERE id = v_upload.short_id AND status = 'initialized';

  RETURN jsonb_build_object(
    'success', true, 'parts_completed', jsonb_array_length(v_parts),
    'parts_total', v_upload.parts_total, 'parts', v_parts
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_record_upload_progress(uuid, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_record_upload_progress(uuid, text, integer, text) TO authenticated;

-- Step 3: the Worker has assembled the object in R2 and probed the real bytes. It hands
-- the MEASURED media facts here — never anything the browser claimed. The short lands in
-- quarantine, not in a feed.
CREATE OR REPLACE FUNCTION public.shorts_complete_upload(
  p_upload_id uuid,
  p_source_size_bytes bigint,
  p_media jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_upload public.short_uploads;
  v_settings public.shorts_settings;
  v_short public.shorts;
  v_duration numeric;
  v_width integer;
  v_height integer;
  v_fps numeric;
  v_reject text;
BEGIN
  SELECT * INTO v_upload FROM public.short_uploads WHERE id = p_upload_id FOR UPDATE;
  IF NOT FOUND OR v_upload.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Upload not found.' USING ERRCODE = '42501';
  END IF;

  -- Idempotent completion: Stripe-style redelivery/retry must not double-count storage
  -- or resurrect an aborted session.
  IF v_upload.status = 'uploaded' THEN
    SELECT * INTO v_short FROM public.shorts WHERE id = v_upload.short_id;
    RETURN jsonb_build_object('success', true, 'duplicate', true,
      'short_id', v_short.id, 'status', v_short.status);
  END IF;
  IF v_upload.status <> 'uploading' AND v_upload.status <> 'initialized' THEN
    RAISE EXCEPTION 'Upload is not completable.' USING ERRCODE = 'S0012';
  END IF;

  -- Re-check authorization at completion, not only at init: a revoked owner, a suspended
  -- page or a disabled feature flag between the two calls must stop the publish.
  v_settings := public.shorts_assert_can_publish(v_upload.business_page_id);

  v_duration := NULLIF(p_media->>'duration_seconds', '')::numeric;
  v_width    := NULLIF(p_media->>'width', '')::integer;
  v_height   := NULLIF(p_media->>'height', '')::integer;
  v_fps      := NULLIF(p_media->>'frame_rate', '')::numeric;

  -- Server-side gate on the measured facts. The Worker already rejects most of this, but
  -- the database is the last line and does not assume the Worker ran.
  IF p_source_size_bytes IS NULL OR p_source_size_bytes <= 0
     OR p_source_size_bytes > v_settings.max_source_bytes THEN
    v_reject := 'size_out_of_range';
  ELSIF v_duration IS NULL OR v_duration <= 0 OR v_duration > v_settings.max_duration_seconds THEN
    v_reject := 'duration_out_of_range';
  ELSIF v_width IS NULL OR v_height IS NULL OR v_width <= 0 OR v_height <= 0 THEN
    v_reject := 'dimensions_unreadable';
  ELSIF v_width > v_settings.max_width OR v_height > v_settings.max_height THEN
    v_reject := 'dimensions_out_of_range';
  ELSIF v_fps IS NOT NULL AND v_fps > v_settings.max_frame_rate THEN
    v_reject := 'frame_rate_out_of_range';
  END IF;

  IF v_reject IS NOT NULL THEN
    UPDATE public.short_uploads
       SET status = 'failed', failure_reason = v_reject, completed_at = now()
     WHERE id = p_upload_id;
    UPDATE public.shorts
       SET status = 'rejected', moderation_status = 'rejected',
           failure_reason = v_reject, moderation_reason = v_reject
     WHERE id = v_upload.short_id;
    PERFORM public.shorts_audit('upload_rejected', v_upload.short_id, v_upload.business_page_id,
      'uploading', 'rejected', jsonb_build_object('reason', v_reject));
    RETURN jsonb_build_object('success', false, 'error', v_reject, 'short_id', v_upload.short_id,
      'purge_key', v_upload.r2_temp_key);
  END IF;

  UPDATE public.short_uploads
     SET status = 'uploaded', source_size_bytes = p_source_size_bytes, completed_at = now()
   WHERE id = p_upload_id;

  UPDATE public.shorts
     SET status = 'quarantined',
         duration_seconds = v_duration,
         width = v_width,
         height = v_height,
         aspect_ratio = round(v_width::numeric / NULLIF(v_height, 0), 4),
         frame_rate = v_fps,
         video_codec = left(COALESCE(p_media->>'video_codec', ''), 100),
         audio_codec = left(COALESCE(p_media->>'audio_codec', ''), 100),
         source_size_bytes = p_source_size_bytes,
         video_path = v_upload.r2_temp_key
   WHERE id = v_upload.short_id
   RETURNING * INTO v_short;

  INSERT INTO public.short_page_usage (business_page_id, period_month, uploads_completed, source_bytes)
  VALUES (v_upload.business_page_id, date_trunc('month', now())::date, 1, p_source_size_bytes)
  ON CONFLICT (business_page_id, period_month) DO UPDATE
    SET uploads_completed = public.short_page_usage.uploads_completed + 1,
        source_bytes = public.short_page_usage.source_bytes + excluded.source_bytes,
        updated_at = now();

  PERFORM public.shorts_audit('upload_completed', v_short.id, v_upload.business_page_id,
    'uploading', 'quarantined', jsonb_build_object('bytes', p_source_size_bytes, 'duration', v_duration));

  RETURN jsonb_build_object('success', true, 'short_id', v_short.id, 'status', v_short.status);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_complete_upload(uuid, bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_complete_upload(uuid, bigint, jsonb) TO authenticated;

-- Step 4: the Worker moved the validated object to its final key and stored a poster it
-- re-encoded itself. Paths are validated against the expected layout so a caller cannot
-- point a short at someone else's object.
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
  IF v_short.status NOT IN ('quarantined', 'validating', 'processing') THEN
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

REVOKE ALL ON FUNCTION public.shorts_attach_media(uuid, text, text, text, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_attach_media(uuid, text, text, text, text, bigint) TO authenticated;

-- Step 5: publish. Moderation decides whether this makes the short live now or queues it.
CREATE OR REPLACE FUNCTION public.shorts_publish(
  p_short_id uuid,
  p_caption text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_country_id uuid DEFAULT NULL,
  p_visibility text DEFAULT 'public',
  p_language text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_short public.shorts;
  v_settings public.shorts_settings;
  v_auto boolean;
  v_status text;
  v_moderation text;
BEGIN
  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Short not found.' USING ERRCODE = '42501'; END IF;

  v_settings := public.shorts_assert_can_publish(v_short.business_page_id);

  -- Idempotent: a retried publish returns the same answer instead of re-timestamping.
  IF v_short.status = 'published' THEN
    RETURN jsonb_build_object('success', true, 'duplicate', true, 'status', 'published');
  END IF;
  IF v_short.status <> 'ready' AND v_short.status <> 'moderation_pending' THEN
    RAISE EXCEPTION 'Short is not ready to publish.' USING ERRCODE = 'S0012';
  END IF;
  IF v_short.video_path IS NULL THEN
    RAISE EXCEPTION 'Short has no playable media.' USING ERRCODE = 'S0016';
  END IF;

  IF p_visibility NOT IN ('public', 'followers', 'private') THEN
    RAISE EXCEPTION 'Invalid visibility.' USING ERRCODE = 'S0017';
  END IF;
  IF p_caption IS NOT NULL AND char_length(p_caption) > v_settings.caption_max_chars THEN
    RAISE EXCEPTION 'Caption is too long.' USING ERRCODE = '22001';
  END IF;

  -- Already-approved content (e.g. a moderator approved it while it sat in the queue)
  -- goes live immediately; otherwise the flag decides queue-or-publish. A raw upload can
  -- never reach 'published' on its own.
  v_auto := v_settings.auto_publish_after_moderation OR v_short.moderation_status = 'approved';

  IF v_auto THEN
    v_status := 'published';
    v_moderation := 'approved';
  ELSE
    v_status := 'moderation_pending';
    v_moderation := CASE WHEN v_short.moderation_status = 'pending' THEN 'pending'
                         ELSE v_short.moderation_status END;
  END IF;

  UPDATE public.shorts
     SET caption = p_caption,
         category = left(NULLIF(btrim(COALESCE(p_category, '')), ''), 100),
         language = left(NULLIF(btrim(COALESCE(p_language, '')), ''), 100),
         country_id = p_country_id,
         visibility = p_visibility,
         status = v_status,
         moderation_status = v_moderation,
         published_at = CASE WHEN v_status = 'published' THEN now() ELSE NULL END
   WHERE id = p_short_id;

  PERFORM public.shorts_audit('publish_requested', p_short_id, v_short.business_page_id,
    v_short.status, v_status, jsonb_build_object('visibility', p_visibility));

  RETURN jsonb_build_object('success', true, 'status', v_status, 'moderation_status', v_moderation);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_publish(uuid, text, text, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_publish(uuid, text, text, uuid, text, text) TO authenticated;

-- Abort / delete. Both return the R2 keys the caller should purge, so storage cleanup is
-- driven by the database's view of what is safe to remove, never by the client's guess.
CREATE OR REPLACE FUNCTION public.shorts_abort_upload(p_upload_id uuid, p_reason text DEFAULT 'cancelled')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_upload public.short_uploads;
BEGIN
  SELECT * INTO v_upload FROM public.short_uploads WHERE id = p_upload_id FOR UPDATE;
  IF NOT FOUND OR v_upload.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Upload not found.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.short_uploads
     SET status = 'aborted', failure_reason = left(COALESCE(p_reason, 'cancelled'), 500)
   WHERE id = p_upload_id AND status IN ('initialized', 'uploading');

  UPDATE public.shorts SET status = 'deleted', deleted_at = now()
   WHERE id = v_upload.short_id AND status IN ('initialized', 'uploading');

  PERFORM public.shorts_audit('upload_aborted', v_upload.short_id, v_upload.business_page_id,
    v_upload.status, 'aborted', jsonb_build_object('reason', p_reason));

  RETURN jsonb_build_object('success', true, 'purge_key', v_upload.r2_temp_key,
    'multipart_id', v_upload.r2_multipart_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_abort_upload(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_abort_upload(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.shorts_delete(p_short_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_short public.shorts;
BEGIN
  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Short not found.' USING ERRCODE = '42501'; END IF;
  IF NOT (public.shorts_can_manage_page(v_short.business_page_id) OR public.shorts_can_moderate()) THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;

  -- Soft delete first: this alone removes it from every feed and from recommendation
  -- eligibility (all feed predicates require deleted_at IS NULL), so the UI never has to
  -- wait on object storage. The moderation trail is preserved on purpose.
  UPDATE public.shorts
     SET status = 'deleted', deleted_at = now(), published_at = NULL,
         ranking_score = 0, quality_score = 0
   WHERE id = p_short_id;

  PERFORM public.shorts_audit('deleted', p_short_id, v_short.business_page_id,
    v_short.status, 'deleted', '{}'::jsonb);

  RETURN jsonb_build_object(
    'success', true,
    'purge_prefixes', jsonb_build_array(
      format('shorts/final/%s/', p_short_id),
      format('shorts/thumbnails/%s/', p_short_id)
    ),
    'purge_keys', COALESCE(
      (SELECT jsonb_agg(r2_temp_key) FROM public.short_uploads WHERE short_id = p_short_id),
      '[]'::jsonb
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_delete(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_delete(uuid) TO authenticated;

-- Expiry sweep for abandoned sessions and stuck pipeline rows. Idempotent, bounded, and
-- called opportunistically by the Worker instead of a scheduled job.
CREATE OR REPLACE FUNCTION public.shorts_cleanup_expired(p_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_keys jsonb;
BEGIN
  IF NOT public.shorts_can_moderate() THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;

  WITH stale AS (
    SELECT id, short_id, r2_temp_key, r2_multipart_id
      FROM public.short_uploads
     WHERE status IN ('initialized', 'uploading')
       AND upload_expires_at < now() - interval '1 hour'
     ORDER BY upload_expires_at
     LIMIT greatest(1, least(COALESCE(p_limit, 50), 500))
  ), marked AS (
    UPDATE public.short_uploads u
       SET status = 'expired', failure_reason = 'expired'
      FROM stale WHERE u.id = stale.id
      RETURNING stale.short_id, stale.r2_temp_key, stale.r2_multipart_id
  ), dropped AS (
    UPDATE public.shorts s
       SET status = 'deleted', deleted_at = now()
      FROM marked WHERE s.id = marked.short_id
       AND s.status IN ('initialized', 'uploading')
      RETURNING s.id
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('key', r2_temp_key, 'multipart_id', r2_multipart_id)), '[]'::jsonb)
    INTO v_keys FROM marked;

  -- Retention: raw per-event telemetry is only needed long enough to aggregate it.
  DELETE FROM public.short_view_events WHERE created_at < now() - interval '90 days';

  RETURN jsonb_build_object('success', true, 'purge', v_keys);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_cleanup_expired(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_cleanup_expired(integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
