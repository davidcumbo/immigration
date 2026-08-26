-- Shorts — moderation, admin controls and cost visibility.
--
-- Staff reach is gated by shorts_can_moderate() = is_admin() OR worker_has_permission('shorts').
-- 'shorts' is a NEW delegable worker permission: it deliberately does not ride on
-- 'approvals' or 'reports', so granting someone the Shorts queue does not hand them the
-- rest of the moderation surface (or vice versa).
--
-- Reporting reuses public.reports, so the existing admin Reports tab already sees Shorts
-- reports; these functions add the Shorts-specific decisions on top.

-- Notifications follow the platform convention established by moderate_post():
-- status 'sent', a deep link, and a timestamped dedupe_key.
CREATE OR REPLACE FUNCTION public.shorts_notify_author(
  p_short_id uuid,
  p_type text,
  p_title text,
  p_body text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_short public.shorts;
BEGIN
  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND OR v_short.author_user_id IS NULL THEN RETURN; END IF;

  INSERT INTO public.notifications
    (user_id, business_id, type, title, content, status, link_path, dedupe_key)
  VALUES (
    v_short.author_user_id, v_short.business_page_id, p_type, p_title, p_body, 'sent',
    '/shorts/' || p_short_id::text,
    p_type || ':' || p_short_id::text || ':' ||
      (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text
  )
  ON CONFLICT (dedupe_key) DO NOTHING;
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_notify_author(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Moderation decision.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_admin_moderate(
  p_short_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_short public.shorts;
  v_status text;
  v_moderation text;
  v_title text;
  v_body text;
BEGIN
  IF NOT public.shorts_can_moderate() THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approve', 'reject', 'remove', 'review', 'restore') THEN
    RAISE EXCEPTION 'Unknown moderation decision.' USING ERRCODE = 'S0017';
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Short not found.' USING ERRCODE = '42501'; END IF;

  CASE p_decision
    WHEN 'approve' THEN
      -- Approval only makes it live if the media is actually attached; otherwise it
      -- returns to the pipeline with the approval already recorded.
      v_moderation := 'approved';
      v_status := CASE WHEN v_short.video_path IS NOT NULL THEN 'published' ELSE v_short.status END;
      v_title := 'Short aprovado';
      v_body := 'O teu Short foi aprovado e já está visível na plataforma.';
    WHEN 'reject' THEN
      v_moderation := 'rejected';
      v_status := 'rejected';
      v_title := 'Short recusado';
      v_body := COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''),
                         'O teu Short foi recusado pela moderação.');
    WHEN 'remove' THEN
      v_moderation := 'removed';
      v_status := 'rejected';
      v_title := 'Short removido';
      v_body := COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''),
                         'O teu Short foi removido pela moderação.');
    WHEN 'review' THEN
      v_moderation := 'under_review';
      v_status := CASE WHEN v_short.status = 'published' THEN 'moderation_pending' ELSE v_short.status END;
      v_title := 'Short em revisão';
      v_body := 'O teu Short voltou para revisão da equipa.';
    ELSE -- restore
      v_moderation := 'approved';
      v_status := CASE WHEN v_short.video_path IS NOT NULL THEN 'published' ELSE 'ready' END;
      v_title := 'Short reposto';
      v_body := 'O teu Short foi reposto e está novamente visível.';
  END CASE;

  UPDATE public.shorts
     SET moderation_status = v_moderation,
         status = v_status,
         moderation_reason = left(COALESCE(p_reason, moderation_reason), 20000),
         moderated_by = auth.uid(),
         moderated_at = now(),
         published_at = CASE
           WHEN v_status = 'published' THEN COALESCE(published_at, now())
           ELSE NULL END,
         deleted_at = CASE WHEN p_decision = 'restore' THEN NULL ELSE deleted_at END,
         -- Rejected/removed content must lose recommendation eligibility immediately,
         -- not just visibility.
         ranking_score = CASE WHEN v_moderation IN ('rejected', 'removed') THEN 0 ELSE ranking_score END
   WHERE id = p_short_id;

  -- Close out the report queue for this short once a decision has been taken.
  IF p_decision IN ('approve', 'reject', 'remove', 'restore') THEN
    UPDATE public.reports
       SET status = CASE WHEN p_decision IN ('reject', 'remove') THEN 'resolved' ELSE 'dismissed' END
     WHERE short_id = p_short_id AND status = 'pending';
  END IF;

  PERFORM public.shorts_notify_author(p_short_id, 'short_moderation', v_title, v_body);
  PERFORM public.shorts_audit('moderated', p_short_id, v_short.business_page_id,
    v_short.moderation_status, v_moderation, jsonb_build_object('decision', p_decision));

  RETURN jsonb_build_object('success', true, 'status', v_status, 'moderation_status', v_moderation);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_admin_moderate(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_admin_moderate(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Admin listing / queue.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_admin_list(
  p_status text DEFAULT NULL,
  p_moderation_status text DEFAULT NULL,
  p_business_page_id uuid DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_rows jsonb;
  v_total bigint;
  v_search text := NULLIF(btrim(COALESCE(p_search, '')), '');
BEGIN
  IF NOT public.shorts_can_moderate() THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_total
    FROM public.shorts s
   WHERE (p_status IS NULL OR s.status = p_status)
     AND (p_moderation_status IS NULL OR s.moderation_status = p_moderation_status)
     AND (p_business_page_id IS NULL OR s.business_page_id = p_business_page_id)
     AND (v_search IS NULL OR s.caption ILIKE '%' || v_search || '%');

  SELECT COALESCE(jsonb_agg(row ORDER BY row->>'created_at' DESC), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', s.id,
      'caption', s.caption,
      'status', s.status,
      'moderation_status', s.moderation_status,
      'moderation_reason', s.moderation_reason,
      'failure_reason', s.failure_reason,
      'visibility', s.visibility,
      'duration_seconds', s.duration_seconds,
      'width', s.width, 'height', s.height,
      'playback_type', s.playback_type,
      'poster_path', s.poster_path,
      'video_path', s.video_path,
      'source_size_bytes', s.source_size_bytes,
      'processed_size_bytes', s.processed_size_bytes,
      'views_count', s.views_count,
      'impressions_count', s.impressions_count,
      'likes_count', s.likes_count,
      'comments_count', s.comments_count,
      'shares_count', s.shares_count,
      'quality_score', s.quality_score,
      'exploration_stage', s.exploration_stage,
      'reports_count', (SELECT count(*) FROM public.reports r WHERE r.short_id = s.id),
      'pending_reports', (SELECT count(*) FROM public.reports r
                           WHERE r.short_id = s.id AND r.status = 'pending'),
      'business_page_id', s.business_page_id,
      'page_name', COALESCE(bp.business_name, bp.name),
      'page_suspended', COALESCE(ps.publishing_suspended, false),
      'author_user_id', s.author_user_id,
      'author_name', pr.full_name,
      'created_at', s.created_at,
      'published_at', s.published_at,
      'deleted_at', s.deleted_at
    ) AS row
    FROM public.shorts s
    LEFT JOIN public.business_profiles bp ON bp.id = s.business_page_id
    LEFT JOIN public.short_page_settings ps ON ps.business_page_id = s.business_page_id
    LEFT JOIN public.profiles pr ON pr.id = s.author_user_id
    WHERE (p_status IS NULL OR s.status = p_status)
      AND (p_moderation_status IS NULL OR s.moderation_status = p_moderation_status)
      AND (p_business_page_id IS NULL OR s.business_page_id = p_business_page_id)
      AND (v_search IS NULL OR s.caption ILIKE '%' || v_search || '%')
    ORDER BY s.created_at DESC
    LIMIT greatest(1, least(COALESCE(p_limit, 25), 100))
    OFFSET greatest(0, COALESCE(p_offset, 0))
  ) listed;

  RETURN jsonb_build_object('total', v_total, 'items', v_rows);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_admin_list(text, text, uuid, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_admin_list(text, text, uuid, text, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- Per-page publishing suspension.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_admin_set_page_suspension(
  p_business_page_id uuid,
  p_suspended boolean,
  p_reason text DEFAULT NULL,
  p_daily_upload_limit integer DEFAULT NULL,
  p_monthly_upload_limit integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF NOT public.shorts_can_moderate() THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.short_page_settings AS ps
    (business_page_id, publishing_suspended, suspension_reason,
     daily_upload_limit, monthly_upload_limit, updated_by)
  VALUES (p_business_page_id, COALESCE(p_suspended, false), left(p_reason, 20000),
          p_daily_upload_limit, p_monthly_upload_limit, auth.uid())
  ON CONFLICT (business_page_id) DO UPDATE SET
    publishing_suspended = excluded.publishing_suspended,
    suspension_reason = excluded.suspension_reason,
    daily_upload_limit = excluded.daily_upload_limit,
    monthly_upload_limit = excluded.monthly_upload_limit,
    updated_by = excluded.updated_by,
    updated_at = now();

  PERFORM public.shorts_audit(
    CASE WHEN COALESCE(p_suspended, false) THEN 'page_suspended' ELSE 'page_unsuspended' END,
    NULL, p_business_page_id, NULL, NULL, jsonb_build_object('reason', p_reason));

  RETURN jsonb_build_object('success', true, 'suspended', COALESCE(p_suspended, false));
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_admin_set_page_suspension(uuid, boolean, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_admin_set_page_suspension(uuid, boolean, text, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- Settings + feature flags. Admin-only (not delegable to a worker): these change spend
-- limits and platform-wide rollout, which is a different class of decision from
-- moderating one video.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_admin_update_settings(p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_settings public.shorts_settings;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'Invalid settings payload.' USING ERRCODE = 'S0017';
  END IF;

  -- Explicit column list: an unknown key in the patch is ignored rather than being
  -- allowed to reach a column it was never meant to touch. Every CHECK on the table
  -- still applies, so an out-of-range value is rejected by the database, not clamped
  -- silently into something the admin did not ask for.
  UPDATE public.shorts_settings SET
    max_duration_seconds = COALESCE((p_patch->>'max_duration_seconds')::integer, max_duration_seconds),
    max_source_bytes = COALESCE((p_patch->>'max_source_bytes')::bigint, max_source_bytes),
    max_width = COALESCE((p_patch->>'max_width')::integer, max_width),
    max_height = COALESCE((p_patch->>'max_height')::integer, max_height),
    max_frame_rate = COALESCE((p_patch->>'max_frame_rate')::numeric, max_frame_rate),
    caption_max_chars = COALESCE((p_patch->>'caption_max_chars')::integer, caption_max_chars),
    upload_ttl_seconds = COALESCE((p_patch->>'upload_ttl_seconds')::integer, upload_ttl_seconds),
    daily_upload_limit = COALESCE((p_patch->>'daily_upload_limit')::integer, daily_upload_limit),
    monthly_upload_limit = COALESCE((p_patch->>'monthly_upload_limit')::integer, monthly_upload_limit),
    monthly_source_bytes_limit = COALESCE((p_patch->>'monthly_source_bytes_limit')::bigint, monthly_source_bytes_limit),
    total_storage_bytes_limit = COALESCE((p_patch->>'total_storage_bytes_limit')::bigint, total_storage_bytes_limit),
    concurrent_upload_limit = COALESCE((p_patch->>'concurrent_upload_limit')::integer, concurrent_upload_limit),
    shorts_enabled = COALESCE((p_patch->>'shorts_enabled')::boolean, shorts_enabled),
    publishing_enabled = COALESCE((p_patch->>'publishing_enabled')::boolean, publishing_enabled),
    processing_enabled = COALESCE((p_patch->>'processing_enabled')::boolean, processing_enabled),
    sponsored_enabled = COALESCE((p_patch->>'sponsored_enabled')::boolean, sponsored_enabled),
    auto_publish_after_moderation = COALESCE((p_patch->>'auto_publish_after_moderation')::boolean, auto_publish_after_moderation),
    ranking = CASE WHEN jsonb_typeof(p_patch->'ranking') = 'object'
                   THEN ranking || (p_patch->'ranking') ELSE ranking END,
    updated_by = auth.uid(),
    updated_at = now()
  WHERE id
  RETURNING * INTO v_settings;

  PERFORM public.shorts_audit('settings_updated', NULL, NULL, NULL, NULL,
    jsonb_build_object('keys', (SELECT jsonb_agg(k) FROM jsonb_object_keys(p_patch) k)));

  RETURN to_jsonb(v_settings);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_admin_update_settings(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_admin_update_settings(jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- Retry a failed pipeline run, without letting a retry resurrect rejected content.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_admin_retry_processing(p_short_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_short public.shorts;
BEGIN
  IF NOT public.shorts_can_moderate() THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Short not found.' USING ERRCODE = '42501'; END IF;

  -- Only a pipeline FAILURE is retryable. A moderation rejection is a human decision and
  -- must go back through shorts_admin_moderate('restore'), not through a retry button.
  IF v_short.status <> 'failed' AND v_short.moderation_status <> 'rejected' THEN
    IF v_short.status NOT IN ('quarantined', 'validating', 'processing') THEN
      RAISE EXCEPTION 'Short is not in a retryable state.' USING ERRCODE = 'S0012';
    END IF;
  END IF;
  IF v_short.moderation_status IN ('rejected', 'removed') THEN
    RAISE EXCEPTION 'Rejected content cannot be retried; restore it first.' USING ERRCODE = 'S0012';
  END IF;
  IF v_short.video_path IS NULL THEN
    RAISE EXCEPTION 'Short has no source media to reprocess.' USING ERRCODE = 'S0016';
  END IF;

  UPDATE public.shorts
     SET status = 'quarantined', failure_reason = NULL
   WHERE id = p_short_id;

  UPDATE public.short_page_usage
     SET processing_failures = greatest(processing_failures - 1, 0), updated_at = now()
   WHERE business_page_id = v_short.business_page_id
     AND period_month = date_trunc('month', now())::date;

  PERFORM public.shorts_audit('processing_retried', p_short_id, v_short.business_page_id,
    v_short.status, 'quarantined', '{}'::jsonb);

  RETURN jsonb_build_object('success', true, 'status', 'quarantined');
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_admin_retry_processing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_admin_retry_processing(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Cost / capacity overview. This is what answers "is Shorts about to cost me money".
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_admin_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_month date := date_trunc('month', now())::date;
BEGIN
  IF NOT public.shorts_can_moderate() THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'totals', (
      SELECT jsonb_build_object(
        'shorts_total', count(*),
        'published', count(*) FILTER (WHERE status = 'published'),
        'awaiting_moderation', count(*) FILTER (WHERE moderation_status IN ('pending', 'under_review')),
        'rejected', count(*) FILTER (WHERE moderation_status IN ('rejected', 'removed')),
        'failed', count(*) FILTER (WHERE status = 'failed'),
        'in_pipeline', count(*) FILTER (WHERE status IN
          ('initialized','uploading','uploaded','quarantined','validating','processing')),
        'storage_bytes', COALESCE(sum(COALESCE(processed_size_bytes, source_size_bytes, 0))
                                  FILTER (WHERE deleted_at IS NULL), 0),
        'source_bytes', COALESCE(sum(source_size_bytes) FILTER (WHERE deleted_at IS NULL), 0),
        'avg_processed_bytes', COALESCE(round(avg(COALESCE(processed_size_bytes, source_size_bytes))
                                        FILTER (WHERE deleted_at IS NULL)), 0),
        'total_views', COALESCE(sum(views_count), 0)
      ) FROM public.shorts
    ),
    'month', (
      SELECT jsonb_build_object(
        'uploads_started', COALESCE(sum(uploads_started), 0),
        'uploads_completed', COALESCE(sum(uploads_completed), 0),
        'source_bytes', COALESCE(sum(source_bytes), 0),
        'processed_bytes', COALESCE(sum(processed_bytes), 0),
        'processing_failures', COALESCE(sum(processing_failures), 0)
      ) FROM public.short_page_usage WHERE period_month = v_month
    ),
    'top_pages', (
      SELECT COALESCE(jsonb_agg(row ORDER BY (row->>'storage_bytes')::bigint DESC), '[]'::jsonb)
      FROM (
        SELECT jsonb_build_object(
          'business_page_id', s.business_page_id,
          'page_name', COALESCE(bp.business_name, bp.name),
          'shorts', count(*),
          'storage_bytes', COALESCE(sum(COALESCE(s.processed_size_bytes, s.source_size_bytes, 0)), 0),
          'views', COALESCE(sum(s.views_count), 0),
          'suspended', COALESCE(bool_or(ps.publishing_suspended), false)
        ) AS row
        FROM public.shorts s
        LEFT JOIN public.business_profiles bp ON bp.id = s.business_page_id
        LEFT JOIN public.short_page_settings ps ON ps.business_page_id = s.business_page_id
        WHERE s.deleted_at IS NULL
        GROUP BY s.business_page_id, bp.business_name, bp.name
        LIMIT 20
      ) pages
    ),
    'limits', (SELECT to_jsonb(x) FROM public.shorts_settings x WHERE id)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_admin_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_admin_overview() TO authenticated;

-- ---------------------------------------------------------------------------
-- One short by id, for the /shorts/:id deep link and the share target.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_get_one(p_short_id uuid)
RETURNS TABLE (
  id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text,
  page_public_id text, author_user_id uuid, caption text, category text, language text,
  duration_seconds numeric, width integer, height integer, aspect_ratio numeric,
  playback_type text, video_path text, master_manifest_path text,
  poster_path text, thumbnail_path text,
  likes_count integer, comments_count integer, shares_count integer, saves_count integer,
  views_count bigint, is_sponsored boolean, published_at timestamptz,
  viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT
    s.id, s.business_page_id,
    COALESCE(bp.business_name, bp.name), bp.logo_url, bp.category, bp.public_id,
    s.author_user_id, s.caption, s.category, s.language,
    s.duration_seconds, s.width, s.height, s.aspect_ratio,
    s.playback_type, s.video_path, s.master_manifest_path, s.poster_path, s.thumbnail_path,
    s.likes_count, s.comments_count, s.shares_count, s.saves_count, s.views_count,
    s.is_sponsored, s.published_at,
    EXISTS (SELECT 1 FROM public.short_likes sl WHERE sl.short_id = s.id AND sl.user_id = auth.uid()),
    EXISTS (SELECT 1 FROM public.saved_items si WHERE si.short_id = s.id AND si.user_id = auth.uid()),
    EXISTS (SELECT 1 FROM public.business_followers bf
             WHERE bf.business_id = s.business_page_id AND bf.user_id = auth.uid()),
    s.quality_score
  FROM public.shorts s
  JOIN public.business_profiles bp ON bp.id = s.business_page_id
  WHERE s.id = p_short_id
    AND (
      public.shorts_is_visible(s)
      OR s.author_user_id = auth.uid()
      OR public.shorts_can_moderate()
    );
$function$;

REVOKE ALL ON FUNCTION public.shorts_get_one(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shorts_get_one(uuid) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Creator's own studio listing (any state, including drafts and failures).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_my_page_shorts(
  p_business_page_id uuid,
  p_limit integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT (public.shorts_can_manage_page(p_business_page_id) OR public.shorts_can_moderate()) THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(row ORDER BY row->>'created_at' DESC), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', s.id, 'caption', s.caption, 'status', s.status,
      'moderation_status', s.moderation_status, 'moderation_reason', s.moderation_reason,
      'failure_reason', s.failure_reason, 'visibility', s.visibility,
      'poster_path', s.poster_path, 'video_path', s.video_path,
      'playback_type', s.playback_type, 'duration_seconds', s.duration_seconds,
      'views_count', s.views_count, 'likes_count', s.likes_count,
      'comments_count', s.comments_count, 'shares_count', s.shares_count,
      'saves_count', s.saves_count, 'quality_score', s.quality_score,
      'created_at', s.created_at, 'published_at', s.published_at
    ) AS row
    FROM public.shorts s
    WHERE s.business_page_id = p_business_page_id
      AND s.deleted_at IS NULL
      AND s.status <> 'initialized'
    ORDER BY s.created_at DESC
    LIMIT greatest(1, least(COALESCE(p_limit, 30), 100))
  ) listed;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_my_page_shorts(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_my_page_shorts(uuid, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
