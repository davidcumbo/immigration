-- Public SEO detail RPCs: the five entity pages that stay readable without a session.
--
-- Extends the surface established by 20260827130000. Same contract, same reasoning: `anon`
-- gains EXECUTE on named functions whose projection is written out here, never SELECT on a
-- table. Nothing is dropped, no policy is created or altered, no USING (true) is added.
--
-- WHAT "PUBLIC" MEANS PER ENTITY. SECURITY DEFINER bypasses RLS, so each function restates its
-- table's real public-visibility predicate. Read off pg_policies in production:
--
--   business_profiles  status = 'active'      (+ deactivated_until, stricter than the policy)
--   accommodations     status = 'active'
--   blog_posts         is_published = true
--   jobs               true
--   events             true
--
-- Each returns NULL when the row is absent or not public, so the Worker turns a draft,
-- suspended, deactivated or pending row into a 404 — indistinguishable from a row that never
-- existed, which is what stops these endpoints being used to enumerate non-public content.
--
-- CONTACT DETAILS ARE DELIBERATELY OMITTED. business_profiles.email/phone and
-- accommodations.contact_email/contact_phone are shown to signed-in users today, and they are
-- NOT in these projections. An anonymous, edge-cacheable, crawler-reachable endpoint is a
-- scraping surface, and publishing owners' inboxes and phone numbers to it would be handing
-- address harvesters a formatted feed. Anonymous visitors get the listing; contact details
-- require an account. That is a deliberate product-affecting decision, made on the security
-- side, and it is the one place these endpoints show less than the signed-in page.
--
-- owner_id / author_id / organizer_id are omitted for the same class of reason: they are
-- internal identifiers that join to a private table and are not needed to render a public page.
-- Where a page shows an author, only the already-public display name and avatar are returned.

-- ---------------------------------------------------------------------------
-- 1. Specialist / business profile.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_business_profile(p_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'id', bp.id,
    'name', bp.name,
    'business_name', bp.business_name,
    'category', bp.category,
    'categories', bp.categories,
    'bio', bp.bio,
    'address', bp.address,
    'logo_url', bp.logo_url,
    'cover_url', bp.cover_url,
    'is_verified', bp.is_verified,
    'reviews_count', bp.reviews_count,
    'followers_count', bp.followers_count,
    'continent_id', bp.continent_id,
    'country_id', bp.country_id,
    'public_id', bp.public_id,
    'created_at', bp.created_at,
    'updated_at', bp.updated_at
  )
  FROM public.business_profiles bp
  WHERE bp.id = p_id
    AND bp.status = 'active'
    AND (bp.deactivated_until IS NULL OR bp.deactivated_until <= now());
$function$;

-- ---------------------------------------------------------------------------
-- 2. Published blog article.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_blog_post(p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'id', b.id,
    'title', b.title,
    'slug', b.slug,
    'content', b.content,
    'summary', b.summary,
    'cover_image', b.cover_image,
    'category', b.category,
    'author_name', b.author_name,
    'read_time', b.read_time,
    'urgency', b.urgency,
    'created_at', b.created_at
  )
  FROM public.blog_posts b
  WHERE b.slug = p_slug
    AND b.is_published = true;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Job listing.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_job(p_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'id', j.id,
    'title', j.title,
    'location', j.location,
    'country', j.country,
    'description', j.description,
    'created_at', j.created_at,
    -- Display identity only. Never author_id, never anything else from profiles.
    'author', CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object(
      'full_name', p.full_name,
      'avatar_url', p.avatar_url
    ) END
  )
  FROM public.jobs j
  LEFT JOIN public.profiles p ON p.id = j.author_id
  WHERE j.id = p_id;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Accommodation listing.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_accommodation(p_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'id', a.id,
    'title', a.title,
    'description', a.description,
    'price', a.price,
    'security_deposit', a.security_deposit,
    'currency', a.currency,
    'location_country', a.location_country,
    'location_city', a.location_city,
    'property_type', a.property_type,
    'rooms', a.rooms,
    'bathrooms', a.bathrooms,
    'amenities', a.amenities,
    'expenses_included', a.expenses_included,
    'rental_contract', a.rental_contract,
    'images', a.images,
    'created_at', a.created_at
  )
  FROM public.accommodations a
  WHERE a.id = p_id
    AND a.status = 'active';
$function$;

-- ---------------------------------------------------------------------------
-- 5. Event.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_event(p_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'id', e.id,
    'title', e.title,
    'category', e.category,
    'description', e.description,
    'country_id', e.country_id,
    'country_name', c.name,
    'city', e.city,
    'venue_name', e.venue_name,
    'address', e.address,
    'event_date', e.event_date,
    'start_time', e.start_time,
    'end_time', e.end_time,
    'timezone', e.timezone,
    'max_participants', e.max_participants,
    'participant_count', e.participant_count,
    'contributions_enabled', e.contributions_enabled,
    'contribution_currency', e.contribution_currency,
    'contribution_minimum', e.contribution_minimum,
    'created_at', e.created_at,
    'organizer', CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object(
      'full_name', p.full_name
    ) END
  )
  FROM public.events e
  LEFT JOIN public.countries c ON c.id = e.country_id
  LEFT JOIN public.profiles p ON p.id = e.organizer_id
  WHERE e.id = p_id;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Sitemap: add upcoming events, now that individual event pages are public.
--
-- Only upcoming events. A past event's page still resolves, but pointing a crawler at a list
-- of dates that have already happened is not a strategic SEO surface. Replaces the function
-- created in 20260827130000; every other list is byte-identical to that version.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_sitemap_data()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'specialists', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', s.id, 'lastmod', s.updated_at) ORDER BY s.updated_at DESC NULLS LAST)
      FROM (
        SELECT bp.id, bp.updated_at
        FROM public.business_profiles bp
        WHERE bp.status = 'active'
          AND (bp.deactivated_until IS NULL OR bp.deactivated_until <= now())
        ORDER BY bp.updated_at DESC NULLS LAST
        LIMIT 500
      ) s
    ), '[]'::jsonb),

    'accommodations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'lastmod', a.created_at) ORDER BY a.created_at DESC NULLS LAST)
      FROM (
        SELECT ac.id, ac.created_at
        FROM public.accommodations ac
        WHERE ac.status = 'active'
        ORDER BY ac.created_at DESC NULLS LAST
        LIMIT 500
      ) a
    ), '[]'::jsonb),

    'blog_posts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('slug', b.slug, 'lastmod', b.created_at) ORDER BY b.created_at DESC NULLS LAST)
      FROM (
        SELECT bl.slug, bl.created_at
        FROM public.blog_posts bl
        WHERE bl.is_published = true
          AND bl.slug IS NOT NULL
        ORDER BY bl.created_at DESC NULLS LAST
        LIMIT 500
      ) b
    ), '[]'::jsonb),

    'jobs', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', j.id, 'lastmod', j.created_at) ORDER BY j.created_at DESC NULLS LAST)
      FROM (
        SELECT jo.id, jo.created_at
        FROM public.jobs jo
        ORDER BY jo.created_at DESC NULLS LAST
        LIMIT 500
      ) j
    ), '[]'::jsonb),

    'events', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', e.id, 'lastmod', e.created_at) ORDER BY e.event_date ASC)
      FROM (
        SELECT ev.id, ev.created_at, ev.event_date
        FROM public.events ev
        WHERE ev.event_date >= current_date
        ORDER BY ev.event_date ASC
        LIMIT 500
      ) e
    ), '[]'::jsonb)
  );
$function$;

-- ---------------------------------------------------------------------------
-- 7. Grants.
--
-- REVOKE FROM PUBLIC before granting, always: Postgres auto-grants EXECUTE on a new function
-- to the PUBLIC pseudo-role, which makes a later `REVOKE ... FROM anon` a silent no-op. That
-- trap is what 20260827104942 existed to clean up.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.public_business_profile(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_blog_post(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_job(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_accommodation(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_event(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.public_business_profile(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_blog_post(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_job(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_accommodation(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_event(uuid) TO anon, authenticated;
