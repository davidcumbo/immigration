-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- Configuration in one request: GET /api/config/bundle (worker/configBundle.ts).
-- ════════════════════════════════════════════════════════════════════════════════════════════════
--
-- WHY. Every app load asked Postgres for its configuration in up to four separate browser → PostgREST
-- requests: rec_get_config (Home), paths_get_config (Paths surfaces), shorts_get_config (Shorts) and
-- support_contact_id (Messages). pg_stat_statements since 2026-09-02 (37 days): 2 308 + 405 + 166 +
-- 210 = 3 089 calls. The Worker now answers all four in ONE request, made of two parts that are kept
-- strictly apart:
--
--   SHARED (identical for every member)        config_shared_bundle()  → Worker KV + colo cache
--     shorts: enabled, publishing_enabled, processing_enabled, sponsored_enabled, limits
--     support_contact_id
--   PER VIEWER (never in a shared cache)       config_viewer_bundle()  → one call per bundle
--     rec      = rec_get_config()      rollout bucket, is_admin(), the viewer's own preferences
--     paths    = paths_get_config()    rollout bucket, is_admin()
--     shorts_viewer: publishable_pages (pages this account owns) and can_moderate (role)
--
-- Which field depends on whom was read from the LIVE definitions (pg_get_functiondef, 2026-10-09),
-- not from the repo:
--   rec_get_config     only `surfaces` is viewer-independent; enabled / learning / onboarded /
--                      personalizationAllowed / homeFeedSessions all depend on rec_is_enabled_for
--                      (is_admin + hash bucket), rec_effective_preferences (the viewer's row) or
--                      rec_home_feed_sessions_enabled_for (is_admin + a second bucket). Kept whole on
--                      the per-viewer side, unchanged, so there is one source of truth for the logic.
--   paths_get_config   every flag passes through paths_is_enabled_for (is_admin + bucket). Same.
--   shorts_get_config  the settings half is shared; publishable_pages and can_moderate are the
--                      per-user authorization state that is the reason shorts_get_config was never
--                      cached (memory: project_redis_cache_layer). They stay per viewer here.
--   support_contact_id a constant for everyone (the oldest admin, else the support e-mail account).
--
-- config_viewer_bundle reproduces shorts_get_config's publishable_pages query VERBATIM (live
-- definition) instead of calling shorts_get_config(), because calling it would also re-read the
-- settings half that now comes from the cache. The rehearsal compares the two answers for real members.
--
-- GRANTS. config_shared_bundle has ZERO auth.uid(): it is server material, EXECUTE for service_role
-- only (the Worker reads it with the service-role key). config_viewer_bundle answers only about the
-- caller (auth.uid()), like the three functions it composes, so it is granted to authenticated.
-- New functions in `public` are granted to anon/authenticated by Supabase's default privileges, so
-- every revoke below is explicit.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

-- ── 1. The shared part: server-only ────────────────────────────────────────────────────────────
create or replace function public.config_shared_bundle()
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'shorts', (
      select jsonb_build_object(
        'enabled', s.shorts_enabled,
        'publishing_enabled', s.publishing_enabled,
        'processing_enabled', s.processing_enabled,
        'sponsored_enabled', s.sponsored_enabled,
        'limits', jsonb_build_object(
          'max_duration_seconds', s.max_duration_seconds,
          'max_source_bytes', s.max_source_bytes,
          'max_width', s.max_width,
          'max_height', s.max_height,
          'max_frame_rate', s.max_frame_rate,
          'caption_max_chars', s.caption_max_chars,
          'upload_ttl_seconds', s.upload_ttl_seconds
        )
      )
      from public.shorts_settings s
      where s.id
    ),
    'support_contact_id', public.support_contact_id()
  );
$function$;

revoke all on function public.config_shared_bundle() from public, anon, authenticated;
grant execute on function public.config_shared_bundle() to service_role;

comment on function public.config_shared_bundle() is
  'SERVER-ONLY (service_role). The viewer-independent configuration (Shorts settings, the support '
  'contact) that the Worker caches for everyone under one key. Zero auth.uid() by design: never add '
  'a per-viewer field here, and never grant it to authenticated.';

-- ── 2. The per-viewer part: one call, only about the caller ────────────────────────────────────
create or replace function public.config_viewer_bundle()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pages jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  -- shorts_get_config's publishable_pages, as live on 2026-10-09.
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
    AND (bp.owner_id = v_uid OR bp.id = v_uid);

  RETURN jsonb_build_object(
    -- Who this answer is about: the Worker refuses an answer that names another account.
    'user_id', v_uid,
    'rec', public.rec_get_config(),
    'paths', public.paths_get_config(),
    'shorts_viewer', jsonb_build_object(
      'publishable_pages', COALESCE(v_pages, '[]'::jsonb),
      'can_moderate', public.shorts_can_moderate()
    )
  );
END;
$function$;

revoke all on function public.config_viewer_bundle() from public, anon;
grant execute on function public.config_viewer_bundle() to authenticated, service_role;

comment on function public.config_viewer_bundle() is
  'The caller''s own configuration (rec_get_config, paths_get_config, and the per-user half of '
  'shorts_get_config) in one call, for GET /api/config/bundle. Never cached in a shared key.';
