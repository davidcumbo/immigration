-- =====================================================================================
-- Unified search, correction to part 1: community_help_requests soft delete + fulfillment.
--
-- THE BUG
-- -------
-- 20260912120000 gave every projection trigger a column list (`AFTER UPDATE OF ...`) so
-- that hot counter writes generate no projection work. For community_help_requests that
-- list was title/description/objective/category/category_other/status/updated_at — and
-- the two mutations shipped the same day write NONE of them:
--
--   community_help_delete()              SET deleted_at, deleted_by, delete_reason
--   community_help_confirm_resolution()  SET fulfillment_stage, fulfillment_stage_updated_at
--
-- So a leader-deleted or resolved-and-archived help request kept its projection row and
-- stayed searchable indefinitely, showing whatever title and status it had at its last
-- in-list write. Found by the concurrent session that shipped those two flows.
--
-- AND THE SEMANTIC THAT CAUSED IT, verified behaviourally rather than assumed:
-- `UPDATE OF col` fires on the columns named in the statement's own SET clause. A BEFORE
-- trigger that assigns NEW.updated_at afterwards does NOT bring updated_at into that set,
-- so the usual set_updated_at() touch cannot be relied on to fire a column-scoped AFTER
-- trigger. Proven with a probe table: BEFORE trigger set the column, `AFTER UPDATE OF
-- <that column>` did not fire. Independently reproduced against a real help request row —
-- a title write moved doc_version 534 -> 644, a fulfillment_stage write left it at 534.
--
-- THE FIX, and why it is not "add two more column names"
-- -----------------------------------------------------
-- Enumerating columns is only safe where the enumeration is cheap to keep true. It is
-- true for the counter-heavy tables (posts, shorts, profiles, business_profiles,
-- community_groups, events, market_items, turismo_journeys), where the list exists to
-- exclude a KNOWN, stable set of hot counter columns and getting it wrong costs write
-- amplification, not correctness.
--
-- community_help_requests is the opposite case: it has no counter columns at all, it is
-- low volume, and it is actively growing new state columns (deleted_at, deleted_by,
-- delete_reason, fulfillment_stage, fulfillment_stage_updated_at all arrived this week).
-- Every new one is another chance to silently leave a deleted request in search. So this
-- trigger drops its column list entirely and fires on any UPDATE. The cost is one extra
-- projection upsert on a table with single-digit row counts; the benefit is that the bug
-- class cannot come back.
--
-- The visibility predicate is fixed too: RLS on this table admits any active/goal_reached
-- row and says nothing about deleted_at, so neither the projection nor hydration would
-- have excluded a soft-deleted row on their own. Both now state it explicitly.
-- =====================================================================================

-- 1. Visibility: a soft-deleted request is not discoverable, whatever its status says.
CREATE OR REPLACE FUNCTION public.search_project_help_request(p_entity_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  r record;
BEGIN
  SELECT h.requester_id AS owner_id,
         (h.status IN ('active', 'goal_reached') AND h.deleted_at IS NULL) AS visible,
         h.title, h.description,
         concat_ws(' ', h.category, h.category_other, h.objective) AS extra,
         coalesce(h.category, h.category_other) AS category,
         h.created_at, coalesce(h.updated_at, h.created_at) AS updated_at
    INTO r
    FROM public.community_help_requests h
   WHERE h.id = p_entity_id;

  IF NOT FOUND OR NOT coalesce(r.visible, false) THEN
    PERFORM public.search_doc_remove('help_request', p_entity_id);
  ELSE
    PERFORM public.search_doc_upsert(
      'help_request', p_entity_id, r.owner_id, r.title, r.description, r.extra,
      r.category, NULL, NULL, NULL, 'public', NULL,
      '/ajuda-comunidade/' || p_entity_id::text, r.created_at, r.updated_at
    );
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.search_project_help_request(uuid) FROM PUBLIC, anon, authenticated;

-- 2. Route the registry's help_request branch through it, leaving every other branch as is.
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
             p.content, left(coalesce(p.content, ''), 3000),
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
      SELECT j.author_id, true, j.title, j.description,
             concat_ws(' ', j.location, j.country), j.country, j.location,
             '/jobs/' || j.id::text, j.created_at, j.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_country, v_city,
             v_link, v_created, v_updated
        FROM public.jobs j WHERE j.id = p_entity_id;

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
             m.category, m.image, '/market', m.created_at,
             coalesce(m.updated_at, m.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.market_items m WHERE m.id = p_entity_id;

    WHEN 'short' THEN
      SELECT s.author_user_id,
             s.status = 'published' AND s.moderation_status = 'approved'
               AND s.deleted_at IS NULL AND s.visibility = 'public',
             coalesce(nullif(btrim(s.caption), ''), 'Short'), s.caption,
             concat_ws(' ', s.category, c.name), s.category, c.name, s.language,
             '/shorts/' || s.id::text, s.created_at, coalesce(s.published_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_language, v_link, v_created, v_updated
        FROM public.shorts s
        LEFT JOIN public.countries c ON c.id = s.country_id
       WHERE s.id = p_entity_id;

    WHEN 'blog_post' THEN
      SELECT b.author_id, coalesce(b.is_published, false), b.title,
             coalesce(b.summary, left(coalesce(b.content, ''), 300)),
             concat_ws(' ', b.category, left(coalesce(b.content, ''), 3000)),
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

REVOKE ALL ON FUNCTION public.search_project_entity(text, uuid) FROM PUBLIC, anon, authenticated;

-- 3. Drop the column list on this one trigger. See the header for why this table, and only
--    this table, gets an unrestricted UPDATE trigger.
DROP TRIGGER IF EXISTS search_sync_help_requests ON public.community_help_requests;
CREATE TRIGGER search_sync_help_requests
  AFTER INSERT OR DELETE OR UPDATE ON public.community_help_requests
  FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

-- 4. Re-project what the gap already left stale.
SELECT public.search_project_entity('help_request', h.id) FROM public.community_help_requests h;

NOTIFY pgrst, 'reload schema';
