-- =====================================================================================
-- Unified search, part 1 of 3: the centralized search projection.
--
-- WHAT THIS REPLACES
-- ------------------
-- src/pages/SearchPage.tsx issued TEN parallel `select('*')` table scans per query, each
-- carrying an `.or()` chain of dozens of ILIKE patterns across several columns. One broad
-- search was ten round trips, ten scans, and a payload of whole rows. This table collapses
-- that into ONE indexed lookup.
--
-- WHAT THIS TABLE IS
-- ------------------
-- A denormalized, bounded, search-only projection of searchable rows that already exist
-- elsewhere. It is an INDEX, never an authority:
--
--   * It decides WHICH rows are candidates for a query.
--   * It never decides WHETHER the caller may see them. That is re-established against the
--     source tables under the caller's own RLS during hydration (part 2).
--
-- It is kept TRANSACTIONALLY consistent, not eventually consistent: every source write
-- carries its own projection upsert/tombstone inside the same transaction, so a row leaves
-- the projection at the instant it stops being publicly visible. That is a deliberately
-- stronger guarantee than an async indexer, and it is what makes the projection safe to
-- read for autocomplete.
--
-- FAILS CLOSED TWICE OVER
-- -----------------------
-- RLS is enabled with NO policy AND no role holds table privileges — the same deliberate
-- shape as community_rate_limits and shorts_rate_limits. Nothing outside the SECURITY
-- DEFINER retrieval functions in part 2 can read it, so the projection can never become a
-- bulk-scrape surface. The advisor's `rls_enabled_no_policy` notice here is expected.
--
-- THE TEXT-GUARDRAIL TRAP (read before adding a column)
-- -----------------------------------------------------
-- 20260825120000_security_inheritance_guardrails.sql attaches enforce_platform_text_safety()
-- to every new public table, deriving a max length from the COLUMN NAME. `search_text`
-- matches its `(^|_)text$` rule and is capped at 6000 characters, and the trigger RAISES
-- rather than truncating. Because the projection write runs inside the SOURCE row's
-- transaction, an over-long projection value would abort the user's own post/job/listing
-- insert. Every text value written here is therefore bounded explicitly by
-- search_doc_clip(), well under each column's guardrail limit, and control characters are
-- flattened for the same reason. Do not add an unbounded text column to this table.
-- =====================================================================================

CREATE SEQUENCE IF NOT EXISTS public.search_doc_version_seq;

CREATE TABLE IF NOT EXISTS public.search_documents (
  entity_type  text        NOT NULL,
  entity_id    uuid        NOT NULL,
  -- Author/owner, when the entity has one. Used to drop blocked and muted people's
  -- content during retrieval; NULL for ownerless reference rows (countries).
  owner_id     uuid,
  title        text        NOT NULL,
  -- Accent-folded, lowercased title, carried as its own column so exact-name and prefix
  -- matching (the dominant autocomplete shape) is a plain indexed comparison.
  title_norm   text        NOT NULL,
  summary      text,
  -- Accent-folded, lowercased haystack: title + summary + type-specific extras.
  search_text  text        NOT NULL,
  lexeme       tsvector    GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, coalesce(search_text, ''))) STORED,
  category     text,
  country      text,
  city         text,
  language     text,
  -- 'public'   = may be placed in the shared Cloudflare AI Search index.
  -- 'internal' = discoverable in-platform but never exported to a shared index.
  visibility   text        NOT NULL DEFAULT 'public',
  thumbnail    text,
  link_path    text        NOT NULL,
  source_created_at timestamptz,
  source_updated_at timestamptz NOT NULL DEFAULT now(),
  -- Monotonic. The external indexer uses it to discard an out-of-order or duplicated
  -- indexing event instead of writing a stale document over a newer one.
  doc_version  bigint      NOT NULL DEFAULT nextval('public.search_doc_version_seq'),
  -- doc_version of the copy the external index currently holds. NULL = never indexed.
  indexed_version bigint,
  indexed_at   timestamptz,
  -- Tombstone. The row outlives the source row, because the external index still holds a
  -- copy and this marker is the only durable record that it must be removed.
  deleted_at   timestamptz,
  PRIMARY KEY (entity_type, entity_id)
);

COMMENT ON TABLE public.search_documents IS
  'Search-only denormalized projection of every searchable entity. An index, never an authority: candidate selection only, with authorization re-established against the source tables under the caller RLS during hydration. Deny-all by design (RLS on, no policy, no grants) - reachable only from the SECURITY DEFINER retrieval functions.';

-- Token/phrase matching (the lexical tier).
CREATE INDEX IF NOT EXISTS search_documents_lexeme_idx
  ON public.search_documents USING gin (lexeme);
-- Fuzzy/substring matching and misspellings (the second lexical tier).
CREATE INDEX IF NOT EXISTS search_documents_text_trgm_idx
  ON public.search_documents USING gin (search_text public.gin_trgm_ops);
-- Autocomplete: prefix + fuzzy on the name alone, without touching the body haystack.
CREATE INDEX IF NOT EXISTS search_documents_title_trgm_idx
  ON public.search_documents USING gin (title_norm public.gin_trgm_ops);
-- Vertical (type-restricted) search and the indexer's per-type sweeps.
CREATE INDEX IF NOT EXISTS search_documents_type_updated_idx
  ON public.search_documents (entity_type, source_updated_at DESC);
-- Blocked/muted author exclusion.
CREATE INDEX IF NOT EXISTS search_documents_owner_idx
  ON public.search_documents (owner_id) WHERE owner_id IS NOT NULL;
-- The external indexer's work queue: rows whose current version is not the indexed one.
CREATE INDEX IF NOT EXISTS search_documents_pending_idx
  ON public.search_documents (doc_version)
  WHERE indexed_version IS DISTINCT FROM doc_version OR deleted_at IS NOT NULL;

ALTER TABLE public.search_documents ENABLE ROW LEVEL SECURITY;

-- Deny-all, both layers. RLS with no policy blocks row access; revoking the grants means
-- PostgREST cannot even see the relation. Only SECURITY DEFINER functions reach it.
REVOKE ALL ON TABLE public.search_documents FROM PUBLIC;
REVOKE ALL ON TABLE public.search_documents FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.search_doc_version_seq FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.search_doc_version_seq FROM anon, authenticated;


-- =====================================================================================
-- Text helpers
-- =====================================================================================

-- Bounds AND sanitizes one projection value. Two jobs, both mandatory (see the guardrail
-- trap in the header): a hard length cap, and control-character/whitespace flattening.
-- A projection value is assembled from several source columns, so it must be normalized
-- after concatenation, not before.
CREATE OR REPLACE FUNCTION public.search_doc_clip(p_text text, p_max integer)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT left(
    btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g')),
    greatest(1, p_max)
  );
$function$;

REVOKE ALL ON FUNCTION public.search_doc_clip(text, integer) FROM PUBLIC, anon, authenticated;

-- Accent-folded, lowercased, bounded haystack. paths_normalize_text() is the platform's
-- existing normalizer (already used by search_profiles and the Paths classifier), reused
-- rather than duplicated so every text comparison on this platform folds accents the same.
CREATE OR REPLACE FUNCTION public.search_doc_norm(VARIADIC p_parts text[])
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path TO 'pg_catalog', 'public'
AS $function$
  -- array_to_string already skips NULL elements, so a type with no city/category
  -- contributes nothing rather than a literal 'null'.
  SELECT public.search_doc_clip(
    public.paths_normalize_text(array_to_string(p_parts, ' ')),
    4000
  );
$function$;

REVOKE ALL ON FUNCTION public.search_doc_norm(text[]) FROM PUBLIC, anon, authenticated;


-- =====================================================================================
-- Upsert / tombstone primitives
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.search_doc_upsert(
  p_entity_type text,
  p_entity_id   uuid,
  p_owner_id    uuid,
  p_title       text,
  p_summary     text,
  p_extra       text,
  p_category    text,
  p_country     text,
  p_city        text,
  p_language    text,
  p_visibility  text,
  p_thumbnail   text,
  p_link_path   text,
  p_created_at  timestamptz,
  p_updated_at  timestamptz
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_title   text := public.search_doc_clip(coalesce(nullif(btrim(p_title), ''), '-'), 200);
  v_summary text := nullif(public.search_doc_clip(p_summary, 300), '');
  v_thumb   text := nullif(public.search_doc_clip(p_thumbnail, 1000), '');
BEGIN
  INSERT INTO public.search_documents AS d (
    entity_type, entity_id, owner_id, title, title_norm, summary, search_text,
    category, country, city, language, visibility, thumbnail, link_path,
    source_created_at, source_updated_at, deleted_at
  )
  VALUES (
    p_entity_type,
    p_entity_id,
    p_owner_id,
    v_title,
    -- Clipped again to the title's own bound: title_norm's guardrail limit (2000) is
    -- lower than search_doc_norm's internal 4000 cap, and v_title is already <= 200.
    public.search_doc_clip(public.search_doc_norm(v_title), 200),
    v_summary,
    public.search_doc_norm(v_title, p_summary, p_extra, p_category, p_country, p_city),
    nullif(public.search_doc_clip(p_category, 120), ''),
    nullif(public.search_doc_clip(p_country, 120), ''),
    nullif(public.search_doc_clip(p_city, 120), ''),
    nullif(public.search_doc_clip(p_language, 40), ''),
    CASE WHEN p_visibility = 'internal' THEN 'internal' ELSE 'public' END,
    v_thumb,
    public.search_doc_clip(coalesce(nullif(p_link_path, ''), '/'), 400),
    p_created_at,
    coalesce(p_updated_at, p_created_at, now()),
    NULL
  )
  ON CONFLICT (entity_type, entity_id) DO UPDATE SET
    owner_id          = EXCLUDED.owner_id,
    title             = EXCLUDED.title,
    title_norm        = EXCLUDED.title_norm,
    summary           = EXCLUDED.summary,
    search_text       = EXCLUDED.search_text,
    category          = EXCLUDED.category,
    country           = EXCLUDED.country,
    city              = EXCLUDED.city,
    language          = EXCLUDED.language,
    visibility        = EXCLUDED.visibility,
    thumbnail         = EXCLUDED.thumbnail,
    link_path         = EXCLUDED.link_path,
    source_created_at = EXCLUDED.source_created_at,
    source_updated_at = EXCLUDED.source_updated_at,
    -- A new version only when the indexed document actually changed. Without this, an
    -- unrelated column update would mint external index work for a byte-identical doc.
    doc_version = CASE
      WHEN d.search_text IS DISTINCT FROM EXCLUDED.search_text
        OR d.title      IS DISTINCT FROM EXCLUDED.title
        OR d.thumbnail  IS DISTINCT FROM EXCLUDED.thumbnail
        OR d.link_path  IS DISTINCT FROM EXCLUDED.link_path
        OR d.visibility IS DISTINCT FROM EXCLUDED.visibility
        OR d.deleted_at IS NOT NULL
      THEN nextval('public.search_doc_version_seq')
      ELSE d.doc_version
    END,
    deleted_at = NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.search_doc_upsert(text, uuid, uuid, text, text, text, text, text, text, text, text, text, text, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;

-- Tombstone rather than DELETE: the external index still holds a copy, and this marker is
-- the only durable record that it must be removed. The indexer hard-deletes the row once
-- the document is gone. Until then the row exists but every retrieval path excludes it
-- with `deleted_at IS NULL`.
CREATE OR REPLACE FUNCTION public.search_doc_remove(p_entity_type text, p_entity_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  UPDATE public.search_documents
     SET deleted_at = now(),
         doc_version = nextval('public.search_doc_version_seq')
   WHERE entity_type = p_entity_type
     AND entity_id = p_entity_id
     AND deleted_at IS NULL;
$function$;

REVOKE ALL ON FUNCTION public.search_doc_remove(text, uuid) FROM PUBLIC, anon, authenticated;


-- =====================================================================================
-- THE REGISTRY.
--
-- One function, dispatching on entity type. Adding a searchable content type is a new
-- branch here plus one CREATE TRIGGER — the retrieval, ranking, hydration and API layers
-- need no change at all. Nothing about a content type is scattered anywhere else in the
-- database.
--
-- Each branch answers exactly two questions:
--   1. is this row currently publicly discoverable? (if not -> tombstone)
--   2. what is its searchable text and display shell? (if so -> upsert)
--
-- It re-reads the source row by id rather than taking a trigger NEW record, which is what
-- lets the SAME code path serve the trigger, the initial backfill and any future
-- reconciliation sweep. A missing row is indistinguishable from an invisible one: both
-- tombstone. That is what makes DELETE handling free.
-- =====================================================================================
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
      -- Only fully public shorts are projected. A 'followers'-visibility short is
      -- discoverable only to that page's followers, which is a per-viewer decision the
      -- projection must not encode; hydration's RLS check would drop it anyway, so
      -- indexing it would only leak its existence.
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

    WHEN 'help_request' THEN
      SELECT h.requester_id, h.status IN ('active', 'goal_reached'), h.title, h.description,
             concat_ws(' ', h.category, h.category_other, h.objective),
             coalesce(h.category, h.category_other),
             '/ajuda-comunidade/' || h.id::text, h.created_at,
             coalesce(h.updated_at, h.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_link,
             v_created, v_updated
        FROM public.community_help_requests h WHERE h.id = p_entity_id;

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

  -- NOT FOUND covers DELETE; NOT v_visible covers unpublish/deactivate/ban/soft-delete.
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

COMMENT ON FUNCTION public.search_project_entity(text, uuid) IS
  'The searchable-entity registry. One branch per content type; adding a type is a branch plus a CREATE TRIGGER, with no change to retrieval, ranking, hydration or the API.';

-- Thin trigger adapter: map the table to its registry type and delegate. Deliberately
-- holds no projection logic of its own, so trigger-driven and backfill-driven projection
-- can never diverge.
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
    WHEN 'jobs' THEN 'job'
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

REVOKE ALL ON FUNCTION public.search_sync_row() FROM PUBLIC, anon, authenticated;


-- =====================================================================================
-- Triggers.
--
-- AFTER, and column-scoped. `UPDATE OF <cols>` is what keeps engagement counters out of
-- the picture: shorts.views_count and posts.likes_count are written on a hot path and are
-- deliberately in NO column list, so a view or a like never generates projection work.
-- Counters are read live from the source row at hydration time instead, which is also
-- what keeps them correct.
-- =====================================================================================

DROP TRIGGER IF EXISTS search_sync_profiles ON public.profiles;
CREATE TRIGGER search_sync_profiles AFTER INSERT OR DELETE OR UPDATE OF
  full_name, username, bio, profession, interests, spoken_languages, avatar_url,
  country, origin_country, current_city, origin_city, preferred_language,
  is_banned, status, deactivated_until
  ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_posts ON public.posts;
CREATE TRIGGER search_sync_posts AFTER INSERT OR DELETE OR UPDATE OF
  title, content, image_url, status, moderated_at
  ON public.posts FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_community_groups ON public.community_groups;
CREATE TRIGGER search_sync_community_groups AFTER INSERT OR DELETE OR UPDATE OF
  name, description, category, country_code, banner_url, created_by
  ON public.community_groups FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_business_profiles ON public.business_profiles;
CREATE TRIGGER search_sync_business_profiles AFTER INSERT OR DELETE OR UPDATE OF
  business_name, name, bio, category, categories, address, public_id, logo_url,
  status, deactivated_until, updated_at
  ON public.business_profiles FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_services ON public.services;
CREATE TRIGGER search_sync_services AFTER INSERT OR DELETE OR UPDATE OF
  title, name, description, duration, business_id, status, moderated_at
  ON public.services FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_jobs ON public.jobs;
CREATE TRIGGER search_sync_jobs AFTER INSERT OR DELETE OR UPDATE OF
  title, description, location, country, author_id
  ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_accommodations ON public.accommodations;
CREATE TRIGGER search_sync_accommodations AFTER INSERT OR DELETE OR UPDATE OF
  title, description, property_type, location_city, location_country, amenities,
  images, status, moderated_at
  ON public.accommodations FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_scholarships ON public.scholarships;
CREATE TRIGGER search_sync_scholarships AFTER INSERT OR DELETE OR UPDATE OF
  title, provider, country, education_level, funding_type, requirements
  ON public.scholarships FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_events ON public.events;
CREATE TRIGGER search_sync_events AFTER INSERT OR DELETE OR UPDATE OF
  title, description, category, venue_name, address, city, country_id, organizer_id
  ON public.events FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_market_items ON public.market_items;
CREATE TRIGGER search_sync_market_items AFTER INSERT OR DELETE OR UPDATE OF
  name, description, category, image, status, seller_id, updated_at
  ON public.market_items FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_shorts ON public.shorts;
CREATE TRIGGER search_sync_shorts AFTER INSERT OR DELETE OR UPDATE OF
  caption, category, language, country_id, status, moderation_status, visibility,
  deleted_at, published_at
  ON public.shorts FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_blog_posts ON public.blog_posts;
CREATE TRIGGER search_sync_blog_posts AFTER INSERT OR DELETE OR UPDATE OF
  title, summary, content, category, cover_image, slug, is_published, author_id
  ON public.blog_posts FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_help_requests ON public.community_help_requests;
CREATE TRIGGER search_sync_help_requests AFTER INSERT OR DELETE OR UPDATE OF
  title, description, objective, category, category_other, status, updated_at
  ON public.community_help_requests FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_turismo_journeys ON public.turismo_journeys;
CREATE TRIGGER search_sync_turismo_journeys AFTER INSERT OR DELETE OR UPDATE OF
  title, description, objective, media_url, status, updated_at
  ON public.turismo_journeys FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_countries ON public.countries;
CREATE TRIGGER search_sync_countries AFTER INSERT OR DELETE OR UPDATE OF name
  ON public.countries FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();


-- =====================================================================================
-- Backfill, through the same registry the triggers use.
-- =====================================================================================
DO $backfill$
DECLARE
  v_pairs text[][] := ARRAY[
    ['profile','profiles'], ['post','posts'], ['community_group','community_groups'],
    ['business','business_profiles'], ['service','services'], ['job','jobs'],
    ['accommodation','accommodations'], ['scholarship','scholarships'], ['event','events'],
    ['market_item','market_items'], ['short','shorts'], ['blog_post','blog_posts'],
    ['help_request','community_help_requests'], ['turismo_journey','turismo_journeys'],
    ['country','countries']
  ];
  i integer;
BEGIN
  FOR i IN 1 .. array_length(v_pairs, 1) LOOP
    EXECUTE format(
      'SELECT public.search_project_entity(%L, t.id) FROM public.%I t',
      v_pairs[i][1], v_pairs[i][2]
    );
  END LOOP;
END;
$backfill$;

NOTIFY pgrst, 'reload schema';
