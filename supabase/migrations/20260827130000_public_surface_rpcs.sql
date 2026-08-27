-- Public surface RPCs: the two datasets a logged-out visitor legitimately needs.
--
-- WHY THIS MIGRATION EXISTS
-- -------------------------
-- 20260827104755 revoked all `anon` access to the public schema. Two intentionally public
-- surfaces broke as a documented, accepted consequence:
--
--   1. signup's continent/country selectors, which run before a session exists
--   2. functions/sitemap.xml.ts, which read listings with the anon key for Google
--
-- Neither can be fixed from application code alone. The backend Worker holds only
-- SUPABASE_ANON_KEY (verified with `wrangler secret list`) — there is no service-role key in
-- that environment — so whatever the Worker can read, `anon` can read. With anon holding no
-- grants at all, the Worker currently cannot reach this data on an unauthenticated caller's
-- behalf by any route.
--
-- The three ways out, and why this is the one taken:
--
--   (a) Restore anon table grants           — explicitly forbidden, and far too broad.
--   (b) Put a service-role key in the Worker — grants full database power to a Worker whose
--                                              job here is reading public country names. The
--                                              blast radius is enormous relative to the data.
--   (c) THIS: SECURITY DEFINER functions with the projection hardcoded in the body.
--
-- (c) is the narrowest of the three and the only one where the projection is enforced by the
-- database rather than by calling code. `anon` gains EXECUTE on exactly two functions that
-- can only ever return the columns written below — not SELECT on any table, no new policy,
-- and no way to widen the result set from outside. A compromised Worker route cannot make
-- these functions return more than they return here.
--
-- NOT DONE, on purpose:
--   - No table grants to anon are restored.
--   - No RLS policy is created, altered or weakened; no `USING (true)` is added anywhere.
--   - No existing function's grants are touched.
--   - Nothing is dropped, truncated or deleted. This migration is purely additive.
--
-- Each function re-implements its table's real public-visibility predicate rather than
-- relying on RLS — SECURITY DEFINER bypasses RLS by design, so the filter has to be written
-- out explicitly and reviewed here. The predicates below were read off pg_policies in
-- production, not guessed:
--
--   business_profiles  business_profiles_select_public  status = 'active'
--   accommodations     accommodations_select_public     status = 'active'
--   blog_posts         blog_posts_select                is_published = true
--   jobs               "Anyone can view jobs"           true
--
-- business_profiles additionally carries `deactivated_until`. The RLS policy does not check
-- it, but a page deactivated until a future date is not something to hand a search engine, so
-- the sitemap function filters on it too. That is deliberately STRICTER than RLS, never looser.

-- ---------------------------------------------------------------------------
-- 1. Geography for pre-auth screens (signup, onboarding).
--
-- Columns are listed one by one. `countries`/`continents` hold nothing sensitive today, but
-- writing `SELECT *` here would mean any column added later is published to anonymous callers
-- automatically. The explicit list makes that a review step instead of an accident.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_reference_geo()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'continents', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) ORDER BY c.name)
      FROM public.continents c
    ), '[]'::jsonb),
    'countries', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('id', c.id, 'name', c.name, 'continent_id', c.continent_id)
        ORDER BY c.name
      )
      FROM public.countries c
    ), '[]'::jsonb)
  );
$function$;

COMMENT ON FUNCTION public.public_reference_geo() IS
  'PUBLIC SURFACE. Anonymous-readable geography for pre-auth screens. Returns only '
  'continents(id,name) and countries(id,name,continent_id). Adding a column here publishes '
  'it to unauthenticated callers — review before changing.';

-- ---------------------------------------------------------------------------
-- 2. Sitemap data.
--
-- Only what is needed to build a URL and a <lastmod>: an identifier and a timestamp. No
-- titles, descriptions, owner ids, contact details, moderation columns or status values leave
-- the database. A crawler needs to know a page exists, not what is on it.
--
-- The identifier column per entity matches how that entity is actually routed in App.tsx —
-- blog posts by slug (/blog?slug=), everything else by id (/specialists/:id and friends).
-- Those ids already appear in every public URL on the site, so this exposes nothing new.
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
    ), '[]'::jsonb)
  );
$function$;

COMMENT ON FUNCTION public.public_sitemap_data() IS
  'PUBLIC SURFACE. Anonymous-readable identifiers + timestamps for search-engine URLs only. '
  'Re-implements each table''s public-visibility predicate explicitly because SECURITY DEFINER '
  'bypasses RLS. Never add a title, body, owner or contact column here.';

-- ---------------------------------------------------------------------------
-- 3. Grants.
--
-- REVOKE FROM PUBLIC first, always. Postgres auto-grants EXECUTE on a newly created function
-- to the PUBLIC pseudo-role, and a later `REVOKE ... FROM anon` against such a function is a
-- silent no-op because anon's access flows through PUBLIC rather than its own ACL entry. That
-- exact trap is what 20260827104942 had to be written to clean up. Revoking PUBLIC here means
-- these two functions carry explicit, individually auditable grants from the moment they
-- exist, and a future `REVOKE ... FROM anon` on them will actually do something.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.public_reference_geo() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_sitemap_data() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.public_reference_geo() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_sitemap_data() TO anon, authenticated;
