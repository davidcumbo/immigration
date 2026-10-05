-- HIMMIH Talent — retirement of the legacy jobs board (public.jobs).
--
-- 20261004210000_himmih_business_talent.sql closed public.jobs for writes (it held one test row,
-- deleted with the owner's consent on 2026-10-04). This migration moves every remaining reader to
-- HIMMIH Talent and then drops the old table:
--
--   * saved_items.job_id         now references talent_jobs (no saved job existed);
--   * search                     the 'job' entity projects and hydrates from talent_jobs;
--   * recommendations            rec_classify_* and rec_surface_jobs read talent_jobs;
--   * sitemap                    lists open Talent jobs;
--   * public_job()               dropped — /api/public/job now calls talent_get_public_job();
--   * public.jobs                dropped.
--
-- Every function below is the production definition of 2026-10-04 with only its job branch
-- changed (and search_sync_row's table name). "Publicly open" is one rule, in one function:
-- an OPEN job of an active organization, not past its closing date, while
-- business.talent.enabled is on.

-- ---------------------------------------------------------------------------
-- 1. One rule for "this Talent job is public"
-- ---------------------------------------------------------------------------

create or replace function public.talent_job_publicly_open(p_org_id uuid, p_status text, p_closes_at timestamptz)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select p_status = 'OPEN'
     and (p_closes_at is null or p_closes_at > now())
     and public.business_flag('business.talent.enabled')
     and exists (select 1 from public.organizations o where o.id = p_org_id and o.status = 'active');
$$;

revoke all on function public.talent_job_publicly_open(uuid, text, timestamptz) from public, anon;
grant execute on function public.talent_job_publicly_open(uuid, text, timestamptz) to authenticated, service_role;

-- Signed-in members may read the public columns of publicly open jobs (needed for saved items).
-- Who created a job and how many applications it has stay out of reach: column-level grant.
revoke select on public.talent_jobs from authenticated;
grant select (id, organization_id, title, description, employment_type, workplace, country_code, city,
              salary_min, salary_max, salary_currency, salary_period, visa_sponsorship, relocation_support,
              status, published_at, closes_at, created_at, updated_at) on public.talent_jobs to authenticated;

drop policy if exists talent_jobs_public_read on public.talent_jobs;
create policy talent_jobs_public_read on public.talent_jobs
  for select to authenticated using ((select public.talent_job_publicly_open(organization_id, status, closes_at)));

-- ---------------------------------------------------------------------------
-- 2. Saved items: "job" now means a HIMMIH Talent job
-- ---------------------------------------------------------------------------

delete from public.saved_items where job_id is not null;
alter table public.saved_items drop constraint if exists saved_items_job_id_fkey;
alter table public.saved_items
  add constraint saved_items_job_id_fkey foreign key (job_id) references public.talent_jobs(id) on delete cascade;

-- ---------------------------------------------------------------------------
-- 3. Search
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.search_sync_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_type text;
  v_id uuid;
BEGIN
  v_type := CASE TG_TABLE_NAME
    WHEN 'profiles' THEN 'profile'
    WHEN 'posts' THEN 'post'
    WHEN 'community_groups' THEN 'community_group'
    WHEN 'business_profiles' THEN 'business'
    WHEN 'services' THEN 'service'
    WHEN 'talent_jobs' THEN 'job'
    WHEN 'accommodations' THEN 'accommodation'
    WHEN 'scholarships' THEN 'scholarship'
    WHEN 'events' THEN 'event'
    WHEN 'market_items' THEN 'market_item'
    WHEN 'shorts' THEN 'short'
    WHEN 'blog_posts' THEN 'blog_post'
    WHEN 'community_help_requests' THEN 'help_request'
    WHEN 'turismo_journeys' THEN 'turismo_journey'
    WHEN 'countries' THEN 'country'
    ELSE NULL
  END;
  IF v_type IS NULL THEN RETURN NULL; END IF;

  v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  PERFORM public.search_project_entity(v_type, v_id);
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.search_project_entity(p_entity_type text, p_entity_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_visible boolean := false;
  v_owner uuid;
  v_title text;
  v_summary text;
  v_extra text;
  v_category text;
  v_country text;
  v_city text;
  v_language text;
  v_thumb text;
  v_link text;
  v_created timestamptz;
  v_updated timestamptz;
BEGIN
  IF p_entity_id IS NULL THEN RETURN; END IF;

  -- Delegated: soft delete makes this branch's visibility rule non-trivial, and it is the
  -- one branch another team actively adds state columns to.
  IF p_entity_type = 'help_request' THEN
    PERFORM public.search_project_help_request(p_entity_id);
    RETURN;
  END IF;

  CASE p_entity_type
    WHEN 'profile' THEN
      SELECT p.id,
             NOT coalesce(p.is_banned, false)
               AND coalesce(p.status, 'active') = 'active'
               AND (p.deactivated_until IS NULL OR p.deactivated_until < now()),
             p.full_name, p.bio,
             concat_ws(' ', p.username, p.profession,
                       array_to_string(coalesce(p.interests, '{}'::text[]), ' '),
                       array_to_string(coalesce(p.spoken_languages, '{}'::text[]), ' ')),
             p.profession, coalesce(p.country, p.origin_country),
             coalesce(p.current_city, p.origin_city), p.preferred_language,
             p.avatar_url, '/profile/' || p.id::text, p.created_at, p.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_language, v_thumb, v_link, v_created, v_updated
        FROM public.profiles p WHERE p.id = p_entity_id;

    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content,
             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao publicacoes post conteudo content',
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video videos youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem imagens photo image picture' END),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce(p.moderated_at, p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;

    WHEN 'community_group' THEN
      SELECT g.created_by, true, g.name, g.description,
             concat_ws(' ', g.category, g.country_code), g.category, g.country_code,
             g.banner_url, '/chat-group/' || g.id::text, g.created_at, g.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_thumb, v_link, v_created, v_updated
        FROM public.community_groups g WHERE g.id = p_entity_id;

    WHEN 'business' THEN
      SELECT b.owner_id,
             b.status = 'active'
               AND (b.deactivated_until IS NULL OR b.deactivated_until < now()),
             coalesce(b.business_name, b.name), b.bio,
             concat_ws(' ', b.category, array_to_string(coalesce(b.categories, '{}'::text[]), ' '),
                       b.address, b.public_id),
             coalesce(b.category, b.categories[1]), b.address, b.logo_url,
             '/specialists/' || b.id::text, b.created_at, coalesce(b.updated_at, b.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_city,
             v_thumb, v_link, v_created, v_updated
        FROM public.business_profiles b WHERE b.id = p_entity_id;

    WHEN 'service' THEN
      SELECT b.owner_id, s.status = 'active',
             coalesce(nullif(btrim(s.title), ''), s.name), s.description, s.duration,
             '/specialists/' || coalesce(s.business_id::text, '') || '?tab=menu',
             s.created_at, coalesce(s.moderated_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_link, v_created, v_updated
        FROM public.services s
        LEFT JOIN public.business_profiles b ON b.id = s.business_id
       WHERE s.id = p_entity_id;

    WHEN 'job' THEN
      -- HIMMIH Talent: only open jobs of active organizations are visible.
      SELECT j.created_by, public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at), j.title, j.description,
             concat_ws(' ', j.city, j.country_code, o.name), j.country_code, j.city,
             '/jobs/' || j.id::text, coalesce(j.published_at, j.created_at), j.updated_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_country, v_city,
             v_link, v_created, v_updated
        FROM public.talent_jobs j JOIN public.organizations o ON o.id = j.organization_id
       WHERE j.id = p_entity_id;

    WHEN 'accommodation' THEN
      SELECT a.owner_id, a.status = 'active', a.title, a.description,
             concat_ws(' ', a.property_type, a.location_city, a.location_country,
                       array_to_string(coalesce(a.amenities, '{}'::text[]), ' ')),
             a.property_type, a.location_country, a.location_city,
             (coalesce(a.images, '{}'::text[]))[1],
             '/accommodations/' || a.id::text, a.created_at,
             coalesce(a.moderated_at, a.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_thumb, v_link, v_created, v_updated
        FROM public.accommodations a WHERE a.id = p_entity_id;

    WHEN 'scholarship' THEN
      SELECT true, s.title, s.requirements,
             concat_ws(' ', s.provider, s.education_level, s.funding_type, s.country),
             s.education_level, s.country, '/statistics/' || s.id::text,
             s.created_at, s.created_at
        INTO v_visible, v_title, v_summary, v_extra, v_category, v_country, v_link,
             v_created, v_updated
        FROM public.scholarships s WHERE s.id = p_entity_id;

    WHEN 'event' THEN
      SELECT e.organizer_id, true, e.title, e.description,
             concat_ws(' ', e.category, e.venue_name, e.address, e.city, c.name),
             e.category, c.name, e.city, '/eventos/' || e.id::text,
             e.created_at, e.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_link, v_created, v_updated
        FROM public.events e
        LEFT JOIN public.countries c ON c.id = e.country_id
       WHERE e.id = p_entity_id;

    WHEN 'market_item' THEN
      SELECT m.seller_id, m.status = 'active', m.name, m.description, m.category,
             m.category, m.image, '/market/' || m.id::text, m.created_at,
             coalesce(m.updated_at, m.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.market_items m WHERE m.id = p_entity_id;

    WHEN 'short' THEN
      SELECT s.author_user_id,
             s.status = 'published' AND s.moderation_status = 'approved'
               AND s.deleted_at IS NULL AND s.visibility = 'public',
             coalesce(nullif(btrim(s.caption), ''), 'Short'), s.caption,
             concat_ws(' ', s.category, c.name, 'short shorts video vídeo vídeos reels curto'),
             s.category, c.name, s.language,
             '/shorts/' || s.id::text, s.created_at, coalesce(s.published_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_language, v_link, v_created, v_updated
        FROM public.shorts s
        LEFT JOIN public.countries c ON c.id = s.country_id
       WHERE s.id = p_entity_id;

    WHEN 'blog_post' THEN
      SELECT b.author_id, coalesce(b.is_published, false), b.title,
             coalesce(b.summary, left(coalesce(b.content, ''), 300)),
             concat_ws(' ', b.category, left(coalesce(b.content, ''), 3000), 'artigo article conteudo content'),
             b.category, b.cover_image,
             '/blog?slug=' || coalesce(b.slug, b.id::text), b.created_at, b.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.blog_posts b WHERE b.id = p_entity_id;

    WHEN 'turismo_journey' THEN
      SELECT t.user_id, t.status = 'published', t.title, t.description, t.objective,
             t.media_url, '/turismo/jornada/' || t.id::text, t.created_at,
             coalesce(t.updated_at, t.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.turismo_journeys t WHERE t.id = p_entity_id;

    WHEN 'country' THEN
      SELECT true, c.name, c.name, '/countries/' || c.id::text
        INTO v_visible, v_title, v_country, v_link
        FROM public.countries c WHERE c.id = p_entity_id;

    ELSE
      RETURN;
  END CASE;

  IF NOT FOUND OR NOT coalesce(v_visible, false) THEN
    PERFORM public.search_doc_remove(p_entity_type, p_entity_id);
  ELSE
    PERFORM public.search_doc_upsert(
      p_entity_type, p_entity_id, v_owner, v_title, v_summary, v_extra,
      v_category, v_country, v_city, v_language, 'public', v_thumb, v_link,
      v_created, v_updated
    );
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.search_hydrate_v1(p_candidates jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_excluded uuid[];
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_candidates IS NULL OR jsonb_typeof(p_candidates) <> 'array' THEN
    RETURN '[]'::jsonb;
  END IF;

  v_excluded := public.search_excluded_user_ids();

  WITH cand AS (
    SELECT (c.value ->> 't')::text AS t,
           (c.value ->> 'id')::uuid AS id,
           coalesce((c.value ->> 's')::numeric, 0) AS retrieval_score
      FROM jsonb_array_elements(p_candidates) WITH ORDINALITY AS c(value, ord)
     WHERE jsonb_typeof(c.value) = 'object'
       AND c.value ? 't' AND c.value ? 'id'
     ORDER BY c.ord
     LIMIT 200
  ),
  ids AS (
    SELECT t, array_agg(DISTINCT id) AS id_list FROM cand GROUP BY t
  ),
  bucket AS (
    SELECT
      (SELECT id_list FROM ids WHERE t = 'profile')         AS profile_ids,
      (SELECT id_list FROM ids WHERE t = 'post')            AS post_ids,
      (SELECT id_list FROM ids WHERE t = 'community_group') AS group_ids,
      (SELECT id_list FROM ids WHERE t = 'business')        AS business_ids,
      (SELECT id_list FROM ids WHERE t = 'service')         AS service_ids,
      (SELECT id_list FROM ids WHERE t = 'job')             AS job_ids,
      (SELECT id_list FROM ids WHERE t = 'accommodation')   AS accommodation_ids,
      (SELECT id_list FROM ids WHERE t = 'scholarship')     AS scholarship_ids,
      (SELECT id_list FROM ids WHERE t = 'event')           AS event_ids,
      (SELECT id_list FROM ids WHERE t = 'market_item')     AS market_ids,
      (SELECT id_list FROM ids WHERE t = 'short')           AS short_ids,
      (SELECT id_list FROM ids WHERE t = 'blog_post')       AS blog_ids,
      (SELECT id_list FROM ids WHERE t = 'help_request')    AS help_ids,
      (SELECT id_list FROM ids WHERE t = 'turismo_journey') AS journey_ids,
      (SELECT id_list FROM ids WHERE t = 'country')         AS country_ids
  ),
  suppressed AS (
    SELECT public.search_profiles_suppressed(coalesce((SELECT profile_ids FROM bucket), '{}'::uuid[])) AS profiles,
           public.search_help_requests_suppressed(coalesce((SELECT help_ids FROM bucket), '{}'::uuid[])) AS helps
  ),
  hydrated AS (
    SELECT 'profile'::text AS t, p.id, p.full_name AS title, p.bio AS description,
           p.avatar_url AS thumbnail, '/profile/' || p.id::text AS link,
           nullif(concat_ws(', ', p.current_city, p.country), '') AS location,
           p.profession AS category, p.created_at,
           p.id AS author_id,
           jsonb_build_object('companions', p.companions_count,
                              'accompanying', p.accompanying_count) AS metrics,
           '{}'::jsonb AS meta
      FROM public.profiles p, bucket b, suppressed s
     WHERE p.id = ANY (coalesce(b.profile_ids, '{}'::uuid[]))
       AND NOT (p.id = ANY (s.profiles))

    UNION ALL
    SELECT 'post', po.id,
           coalesce(nullif(btrim(po.title), ''), left(coalesce(po.content, ''), 120)),
           left(coalesce(po.content, ''), 400), po.image_url,
           '/post/' || po.id::text, NULL, NULL, po.created_at, po.author_id,
           jsonb_build_object('likes', po.likes_count, 'comments', po.comments_count,
                              'reposts', po.reposts_count),
           jsonb_build_object('isTurismo', coalesce(po.is_turismo, false))
      FROM public.posts po, bucket b
     WHERE po.id = ANY (coalesce(b.post_ids, '{}'::uuid[]))
       AND po.status = 'approved'

    UNION ALL
    SELECT 'community_group', g.id, g.name, g.description, g.banner_url,
           '/chat-group/' || g.id::text, g.country_code, g.category, g.created_at,
           g.created_by,
           jsonb_build_object('members', coalesce(g.members_count, g.member_count, 0)),
           jsonb_build_object('flag', g.flag)
      FROM public.community_groups g, bucket b
     WHERE g.id = ANY (coalesce(b.group_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'business', bp.id, coalesce(bp.business_name, bp.name), bp.bio, bp.logo_url,
           '/specialists/' || bp.id::text, bp.address,
           coalesce(bp.category, bp.categories[1]), bp.created_at, bp.owner_id,
           jsonb_build_object('followers', bp.followers_count, 'reviews', bp.reviews_count),
           jsonb_build_object('verified', coalesce(bp.is_verified, false),
                              'publicId', bp.public_id)
      FROM public.business_profiles bp, bucket b
     WHERE bp.id = ANY (coalesce(b.business_ids, '{}'::uuid[]))
       AND bp.status = 'active'
       AND (bp.deactivated_until IS NULL OR bp.deactivated_until < now())

    UNION ALL
    SELECT 'service', s.id, coalesce(nullif(btrim(s.title), ''), s.name), s.description,
           NULL, '/specialists/' || coalesce(s.business_id::text, '') || '?tab=menu',
           NULL, NULL, s.created_at, bp2.owner_id,
           '{}'::jsonb,
           jsonb_build_object('price', s.price, 'currency', s.currency,
                              'duration', s.duration, 'businessId', s.business_id)
      FROM public.services s
      LEFT JOIN public.business_profiles bp2 ON bp2.id = s.business_id
      CROSS JOIN bucket b
     WHERE s.id = ANY (coalesce(b.service_ids, '{}'::uuid[]))
       AND s.status = 'active'

    UNION ALL
    -- No author: this function runs as the member, and talent_jobs.created_by is not granted to
    -- members (section 1). Reading it would fail the whole search, not just the job rows.
    SELECT 'job', j.id, j.title, left(coalesce(j.description, ''), 400), NULL,
           '/jobs/' || j.id::text, nullif(concat_ws(', ', j.city, j.country_code), ''),
           NULL, coalesce(j.published_at, j.created_at), NULL::uuid, '{}'::jsonb, '{}'::jsonb
      FROM public.talent_jobs j, bucket b
     WHERE j.id = ANY (coalesce(b.job_ids, '{}'::uuid[]))
       AND public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at)

    UNION ALL
    SELECT 'accommodation', a.id, a.title, left(coalesce(a.description, ''), 400),
           (coalesce(a.images, '{}'::text[]))[1], '/accommodations/' || a.id::text,
           nullif(concat_ws(', ', a.location_city, a.location_country), ''),
           a.property_type, a.created_at, a.owner_id, '{}'::jsonb,
           jsonb_build_object('price', a.price, 'currency', a.currency,
                              'rooms', a.rooms, 'bathrooms', a.bathrooms)
      FROM public.accommodations a, bucket b
     WHERE a.id = ANY (coalesce(b.accommodation_ids, '{}'::uuid[]))
       AND a.status = 'active'

    UNION ALL
    SELECT 'scholarship', sc.id, sc.title, left(coalesce(sc.requirements, ''), 400), NULL,
           '/statistics/' || sc.id::text, sc.country, sc.education_level, sc.created_at,
           NULL, '{}'::jsonb,
           jsonb_build_object('provider', sc.provider, 'deadline', sc.deadline,
                              'fundingType', sc.funding_type)
      FROM public.scholarships sc, bucket b
     WHERE sc.id = ANY (coalesce(b.scholarship_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'event', e.id, e.title, left(coalesce(e.description, ''), 400), NULL,
           '/eventos/' || e.id::text, nullif(concat_ws(', ', e.city, co.name), ''),
           e.category, e.created_at, e.organizer_id,
           jsonb_build_object('participants', e.participant_count),
           jsonb_build_object('eventDate', e.event_date, 'venue', e.venue_name)
      FROM public.events e
      LEFT JOIN public.countries co ON co.id = e.country_id
      CROSS JOIN bucket b
     WHERE e.id = ANY (coalesce(b.event_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'market_item', m.id, m.name, left(coalesce(m.description, ''), 400), m.image,
           '/market/' || m.id::text, NULL, m.category, m.created_at, m.seller_id,
           jsonb_build_object('sales', m.sales_count, 'rating', m.rating),
           jsonb_build_object('price', m.price, 'isDigital', coalesce(m.is_digital, false))
      FROM public.market_items m, bucket b
     WHERE m.id = ANY (coalesce(b.market_ids, '{}'::uuid[]))
       AND m.status = 'active'

    UNION ALL
    SELECT 'short', sh.id, coalesce(nullif(btrim(sh.caption), ''), 'Short'),
           left(coalesce(sh.caption, ''), 400), NULL, '/shorts/' || sh.id::text,
           co2.name, sh.category, sh.created_at, sh.author_user_id,
           jsonb_build_object('views', sh.views_count, 'likes', sh.likes_count,
                              'comments', sh.comments_count),
           jsonb_build_object('durationSeconds', sh.duration_seconds, 'posterPath', sh.poster_path, 'videoPath', sh.video_path)
      FROM public.shorts sh
      LEFT JOIN public.countries co2 ON co2.id = sh.country_id
      CROSS JOIN bucket b
     WHERE sh.id = ANY (coalesce(b.short_ids, '{}'::uuid[]))
       AND sh.status = 'published'
       AND sh.moderation_status = 'approved'
       AND sh.deleted_at IS NULL
       AND sh.visibility = 'public'

    UNION ALL
    SELECT 'blog_post', bl.id, bl.title,
           coalesce(bl.summary, left(coalesce(bl.content, ''), 400)), bl.cover_image,
           '/blog?slug=' || coalesce(bl.slug, bl.id::text), NULL, bl.category,
           bl.created_at, bl.author_id, '{}'::jsonb,
           jsonb_build_object('isNews', coalesce(bl.is_news, false),
                              'readTime', bl.read_time, 'authorName', bl.author_name)
      FROM public.blog_posts bl, bucket b
     WHERE bl.id = ANY (coalesce(b.blog_ids, '{}'::uuid[]))
       AND bl.is_published = true

    UNION ALL
    SELECT 'help_request', h.id, h.title, left(coalesce(h.description, ''), 400), NULL,
           '/ajuda-comunidade/' || h.id::text, NULL,
           coalesce(h.category, h.category_other), h.created_at, h.requester_id,
           '{}'::jsonb,
           jsonb_build_object('targetAmount', h.target_amount, 'currency', h.currency,
                              'status', h.status)
      FROM public.community_help_requests h, bucket b, suppressed s
     WHERE h.id = ANY (coalesce(b.help_ids, '{}'::uuid[]))
       AND h.status IN ('active', 'goal_reached')
       AND NOT (h.id = ANY (s.helps))

    UNION ALL
    SELECT 'turismo_journey', tj.id, tj.title, left(coalesce(tj.description, ''), 400),
           tj.media_url, '/turismo/jornada/' || tj.id::text, NULL, NULL, tj.created_at,
           tj.user_id,
           jsonb_build_object('likes', tj.likes_count, 'comments', tj.comments_count),
           '{}'::jsonb
      FROM public.turismo_journeys tj, bucket b
     WHERE tj.id = ANY (coalesce(b.journey_ids, '{}'::uuid[]))
       AND tj.status = 'published'

    UNION ALL
    SELECT 'country', c.id, c.name, NULL, NULL, '/countries/' || c.id::text, c.name,
           NULL, NULL, NULL, '{}'::jsonb, '{}'::jsonb
      FROM public.countries c, bucket b
     WHERE c.id = ANY (coalesce(b.country_ids, '{}'::uuid[]))
  ),
  -- ONE moderation check covering every author across every content type at once.
  suppressed_authors AS (
    SELECT public.search_profiles_suppressed(
             coalesce((SELECT array_agg(DISTINCT h.author_id) FROM hydrated h
                        WHERE h.author_id IS NOT NULL), '{}'::uuid[])
           ) AS ids
  )
  SELECT coalesce(jsonb_agg(to_jsonb(r) - 'sort_type' - 'sort_id'
                            ORDER BY r.relevance DESC, r.sort_type, r.sort_id), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT h.t AS type, h.id, h.title, h.description, h.thumbnail, h.link,
             h.location, h.category, h.created_at AS "createdAt", h.metrics, h.meta,
             c.retrieval_score AS relevance,
             CASE WHEN au.id IS NULL THEN NULL ELSE
               jsonb_build_object('id', au.id, 'name', au.full_name, 'avatar', au.avatar_url)
             END AS author,
             h.t AS sort_type, h.id AS sort_id
        FROM hydrated h
        JOIN cand c ON c.t = h.t AND c.id = h.id
        LEFT JOIN public.profiles au
               ON au.id = h.author_id
              AND NOT ((SELECT ids FROM suppressed_authors) @> ARRAY[au.id])
       WHERE h.author_id IS NULL OR NOT (h.author_id = ANY (v_excluded))
    ) r;

  RETURN v_result;
END;
$function$;

drop trigger if exists search_sync_talent_jobs on public.talent_jobs;
create trigger search_sync_talent_jobs
  after insert or delete or update of title, description, city, country_code, status, closes_at on public.talent_jobs
  for each row execute function public.search_sync_row();

-- Remove the legacy job's (already soft-deleted) search document for good.
update public.search_documents set deleted_at = coalesce(deleted_at, now())
 where entity_type = 'job' and not exists (select 1 from public.talent_jobs j where j.id = entity_id);

-- ---------------------------------------------------------------------------
-- 4. Sitemap and recommendations
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.public_sitemap_data()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT jsonb_build_object(
    'specialists', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', s.id, 'lastmod', s.updated_at) ORDER BY s.updated_at DESC NULLS LAST)
      FROM (SELECT bp.id, bp.updated_at FROM public.business_profiles bp
            WHERE bp.status = 'active' AND (bp.deactivated_until IS NULL OR bp.deactivated_until <= now())
            ORDER BY bp.updated_at DESC NULLS LAST LIMIT 500) s), '[]'::jsonb),
    'accommodations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'lastmod', a.created_at) ORDER BY a.created_at DESC NULLS LAST)
      FROM (SELECT ac.id, ac.created_at FROM public.accommodations ac
            WHERE ac.status = 'active' ORDER BY ac.created_at DESC NULLS LAST LIMIT 500) a), '[]'::jsonb),
    'blog_posts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('slug', b.slug, 'lastmod', b.created_at) ORDER BY b.created_at DESC NULLS LAST)
      FROM (SELECT bl.slug, bl.created_at FROM public.blog_posts bl
            WHERE bl.is_published = true AND bl.slug IS NOT NULL
            ORDER BY bl.created_at DESC NULLS LAST LIMIT 500) b), '[]'::jsonb),
    'jobs', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', j.id, 'lastmod', j.updated_at) ORDER BY j.published_at DESC NULLS LAST)
      FROM (SELECT jo.id, jo.updated_at, jo.published_at FROM public.talent_jobs jo
            WHERE public.talent_job_publicly_open(jo.organization_id, jo.status, jo.closes_at)
            ORDER BY jo.published_at DESC NULLS LAST LIMIT 500) j), '[]'::jsonb),
    'events', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', e.id, 'lastmod', e.created_at) ORDER BY e.event_date ASC)
      FROM (SELECT ev.id, ev.created_at, ev.event_date FROM public.events ev
            WHERE ev.event_date >= current_date ORDER BY ev.event_date ASC LIMIT 500) e), '[]'::jsonb)
  );
$function$;

CREATE OR REPLACE FUNCTION public.rec_classify_entity(p_kind text, p_id uuid, p_force boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_classifier_version constant smallint := 1;
  v_text text;
  v_country uuid;
  v_city text;
  v_language text;
  v_author uuid;
  v_business uuid;
  v_created timestamptz;
  v_found boolean := false;
  m jsonb;
BEGIN
  IF p_id IS NULL OR p_kind IS NULL THEN RETURN; END IF;

  -- Video keeps its own, more specialised classifiers (they read the author's explicit
  -- country tag and the YouTube enrichment fields). Delegate rather than duplicate.
  IF p_kind = 'post' THEN
    PERFORM public.paths_classify_post(p_id, COALESCE(p_force, false));
    RETURN;
  ELSIF p_kind = 'short' THEN
    PERFORM public.paths_classify_short(p_id, COALESCE(p_force, false));
    RETURN;
  END IF;

  IF p_kind NOT IN (
    'story', 'profile', 'specialist', 'service', 'community',
    'job', 'accommodation', 'event', 'blog'
  ) THEN
    RETURN;
  END IF;

  IF NOT COALESCE(p_force, false) AND EXISTS (
    SELECT 1 FROM public.path_content_tags
     WHERE kind = p_kind AND target_id = p_id
       AND classifier_version >= v_classifier_version
  ) THEN
    RETURN;
  END IF;

  -- ---- per-kind source extraction -------------------------------------------------
  IF p_kind = 'story' THEN
    SELECT COALESCE(t.description, ''), NULL::uuid, NULL::text, NULL::text,
           t.user_id, NULL::uuid, t.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.turismo_posts t WHERE t.id = p_id;

  ELSIF p_kind = 'profile' THEN
    -- A person is described by what they say about themselves plus the structured fields
    -- they filled in. Nothing sensitive is read: no email, no birth date, no location
    -- history — only the self-authored, already-public profile surface.
    SELECT concat_ws(' ', pr.bio, pr.profession, array_to_string(pr.interests, ' '),
                     pr.current_city, pr.country, pr.origin_country),
           public.rec_resolve_country(pr.country),
           NULLIF(btrim(COALESCE(pr.current_city, '')), ''),
           NULLIF(btrim(COALESCE(pr.language, '')), ''),
           pr.id, NULL::uuid, pr.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.profiles pr WHERE pr.id = p_id;

  ELSIF p_kind = 'specialist' THEN
    SELECT concat_ws(' ', b.business_name, b.name, b.bio, b.category,
                     array_to_string(b.categories, ' ')),
           b.country_id,
           NULL::text, NULL::text,
           b.owner_id, b.id, b.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.business_profiles b WHERE b.id = p_id;

  ELSIF p_kind = 'service' THEN
    SELECT concat_ws(' ', s.title, s.name, s.description,
                     b.category, array_to_string(b.categories, ' ')),
           b.country_id, NULL::text, NULL::text,
           b.owner_id, s.business_id, s.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.services s
      LEFT JOIN public.business_profiles b ON b.id = s.business_id
     WHERE s.id = p_id;

  ELSIF p_kind = 'community' THEN
    SELECT concat_ws(' ', g.name, g.description, g.category, g.country_code),
           public.rec_resolve_country(g.country_code),
           NULL::text, NULL::text,
           g.created_by, NULL::uuid, g.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.community_groups g WHERE g.id = p_id;

  ELSIF p_kind = 'job' THEN
    SELECT concat_ws(' ', j.title, j.description, j.city, j.country_code),
           public.rec_resolve_country(j.country_code),
           NULLIF(btrim(COALESCE(j.city, '')), ''), NULL::text,
           j.created_by, NULL::uuid, j.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.talent_jobs j WHERE j.id = p_id;

  ELSIF p_kind = 'accommodation' THEN
    SELECT concat_ws(' ', a.title, a.description, a.property_type,
                     a.location_city, a.location_country),
           public.rec_resolve_country(a.location_country),
           NULLIF(btrim(COALESCE(a.location_city, '')), ''), NULL::text,
           a.owner_id, NULL::uuid, a.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.accommodations a WHERE a.id = p_id;

  ELSIF p_kind = 'event' THEN
    SELECT concat_ws(' ', e.title, e.description, e.category, e.city, e.venue_name),
           e.country_id,
           NULLIF(btrim(COALESCE(e.city, '')), ''), NULL::text,
           e.organizer_id, NULL::uuid, e.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.events e WHERE e.id = p_id;

  ELSIF p_kind = 'blog' THEN
    -- Only the summary and title are matched, not the full article body: a long article
    -- mentions many countries in passing and the body drowns the subject in noise.
    SELECT concat_ws(' ', bp.title, bp.summary, bp.category),
           NULL::uuid, NULL::text, NULL::text,
           bp.author_id, NULL::uuid, bp.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.blog_posts bp WHERE bp.id = p_id;
  END IF;

  IF NOT COALESCE(v_found, false) THEN RETURN; END IF;

  m := public.rec_match_keywords(v_text);

  INSERT INTO public.path_content_tags AS t (
    kind, target_id, topics, intent_types, country_id, origin_country_id,
    city, industry, immigration_stage, language,
    author_id, business_id, entity_created_at,
    match_strength, classifier_version, classified_at
  )
  VALUES (
    p_kind, p_id,
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(m->'topics', '[]'::jsonb))),
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(m->'intents', '[]'::jsonb))),
    -- A structured country column on the entity itself always beats a text heuristic.
    COALESCE(v_country, NULLIF(m->>'country', '')::uuid),
    NULLIF(m->>'origin', '')::uuid,
    COALESCE(v_city, m->>'city'),
    m->>'industry',
    m->>'stage',
    v_language,
    v_author, v_business, v_created,
    COALESCE((m->>'strength')::numeric, 0),
    v_classifier_version, now()
  )
  ON CONFLICT (kind, target_id) DO UPDATE SET
    topics = EXCLUDED.topics,
    intent_types = EXCLUDED.intent_types,
    country_id = EXCLUDED.country_id,
    origin_country_id = EXCLUDED.origin_country_id,
    city = EXCLUDED.city,
    industry = EXCLUDED.industry,
    immigration_stage = EXCLUDED.immigration_stage,
    language = EXCLUDED.language,
    author_id = EXCLUDED.author_id,
    business_id = EXCLUDED.business_id,
    entity_created_at = EXCLUDED.entity_created_at,
    match_strength = EXCLUDED.match_strength,
    classifier_version = EXCLUDED.classifier_version,
    classified_at = now();
END;
$function$;

CREATE OR REPLACE FUNCTION public.rec_classify_pending(p_kind text, p_limit integer DEFAULT 10)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_id uuid;
  v_done integer := 0;
  v_budget integer := greatest(0, least(COALESCE(p_limit, 10), 50));
BEGIN
  IF v_budget = 0 OR p_kind IS NULL THEN RETURN 0; END IF;

  FOR v_id IN
    SELECT x.id FROM (
      SELECT s.id, s.created_at FROM public.turismo_posts s
       WHERE p_kind = 'story' AND s.status = 'ready' AND s.expires_at > now()
      UNION ALL
      SELECT b.id, b.created_at FROM public.business_profiles b
       WHERE p_kind = 'specialist' AND b.status = 'active'
      UNION ALL
      SELECT sv.id, sv.created_at FROM public.services sv
       WHERE p_kind = 'service' AND sv.status = 'active'
      UNION ALL
      SELECT g.id, g.created_at FROM public.community_groups g
       WHERE p_kind = 'community'
      UNION ALL
      SELECT j.id, j.created_at FROM public.talent_jobs j
       WHERE p_kind = 'job' AND j.status = 'OPEN'
      UNION ALL
      SELECT a.id, a.created_at FROM public.accommodations a
       WHERE p_kind = 'accommodation' AND a.status = 'active'
      UNION ALL
      SELECT e.id, e.created_at FROM public.events e
       WHERE p_kind = 'event' AND e.event_date >= current_date - 1
      UNION ALL
      SELECT bl.id, bl.created_at FROM public.blog_posts bl
       WHERE p_kind = 'blog' AND bl.is_published
      UNION ALL
      SELECT pr.id, pr.created_at FROM public.profiles pr
       WHERE p_kind = 'profile' AND NOT COALESCE(pr.is_banned, false)
         AND COALESCE(pr.status, 'active') = 'active'
    ) x
    LEFT JOIN public.path_content_tags t
      ON t.kind = p_kind AND t.target_id = x.id
    WHERE t.target_id IS NULL
    ORDER BY x.created_at DESC
    LIMIT v_budget
  LOOP
    PERFORM public.rec_classify_entity(p_kind, v_id, false);
    v_done := v_done + 1;
  END LOOP;

  RETURN v_done;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rec_surface_jobs(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_hl numeric;
  v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'jobs', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_hl := public.paths_knob(w, 'freshness_half_life_hours', 168, 1, 100000);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'jobs')::boolean, true);

  WITH candidates AS (
    SELECT j.id, j.title, j.city AS location, j.country_code AS country, j.created_by AS author_id,
           coalesce(j.published_at, j.created_at) AS created_at,
           t.topics AS topics, t.country_id AS country_id, t.industry AS industry
      FROM public.talent_jobs j
      LEFT JOIN public.path_content_tags t ON t.kind = 'job' AND t.target_id = j.id
     WHERE public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at)
     ORDER BY coalesce(j.published_at, j.created_at) DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 2.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.5, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_industry', 2.5, 0, 20)
          * public.rec_dim_match(p, 'industry', c.industry)
        ELSE 0 END)
      + public.paths_knob(w, 'w_freshness', 3.0, 0, 20)
        * public.rec_freshness(c.created_at, v_hl) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.author_id, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'job', c.id, v_fatigue, v_cooldown)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'job', r.topics, r.country_id,
                                           r.author_id, NULL, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'title', r.title, 'location', r.location, 'country', r.country,
                 'createdAt', r.created_at)
             ) AS obj, r.score, r.created_at
        FROM scored r
       ORDER BY r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'jobs',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- Tags of the deleted legacy job.
delete from public.path_content_tags t
 where t.kind = 'job' and not exists (select 1 from public.talent_jobs j where j.id = t.target_id);

-- ---------------------------------------------------------------------------
-- 5. The old board itself
-- ---------------------------------------------------------------------------

drop function if exists public.public_job(uuid);
drop table if exists public.jobs;

NOTIFY pgrst, 'reload schema';
