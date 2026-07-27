-- ============================================================================
-- Migration: admin report — business pages rated badly by users
-- Created At: 2026-07-26
--
-- Powers the "Bad Reviews" admin tab. Aggregated in the database rather than by
-- pulling every review into the browser, so the tab stays cheap as reviews grow.
--
-- SECURITY DEFINER + an is_admin() check: individual reviews are public to read,
-- but this cross-business ranking is a moderation tool, so it is admin-only and
-- EXECUTE is revoked from PUBLIC/anon.
--
-- A page is flagged on either signal: an average BELOW the midpoint (< 3.0), or at
-- least one individual bad rating (<= 2). The average test is strict `<` on purpose —
-- a page sitting on exactly 3.0 with no low rating is neutral, not bad.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_business_review_stats(
    p_max_avg NUMERIC DEFAULT 3.0,
    p_bad_rating SMALLINT DEFAULT 2
) RETURNS TABLE (
    business_id UUID,
    business_name TEXT,
    logo_url TEXT,
    status TEXT,
    owner_id UUID,
    owner_name TEXT,
    avg_rating NUMERIC,
    reviews_count BIGINT,
    bad_reviews_count BIGINT,
    last_bad_comment TEXT,
    last_bad_at TIMESTAMPTZ
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
    IF auth.uid() IS NULL OR NOT public.is_admin() THEN
        RAISE EXCEPTION 'Apenas um administrador pode ver esta análise.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        b.id,
        COALESCE(b.business_name, b.name),
        b.logo_url,
        b.status,
        b.owner_id,
        p.full_name,
        ROUND(AVG(r.rating)::numeric, 2),
        COUNT(*)::bigint,
        COUNT(*) FILTER (WHERE r.rating <= p_bad_rating)::bigint,
        (SELECT r2.comment
           FROM public.reviews r2
          WHERE r2.business_id = b.id
            AND r2.rating <= p_bad_rating
            AND r2.comment IS NOT NULL
            AND btrim(r2.comment) <> ''
          ORDER BY r2.created_at DESC
          LIMIT 1),
        (SELECT MAX(r3.created_at)
           FROM public.reviews r3
          WHERE r3.business_id = b.id AND r3.rating <= p_bad_rating)
    FROM public.reviews r
    JOIN public.business_profiles b ON b.id = r.business_id
    LEFT JOIN public.profiles p ON p.id = b.owner_id
    GROUP BY b.id, b.business_name, b.name, b.logo_url, b.status, b.owner_id, p.full_name
    HAVING AVG(r.rating) < p_max_avg
        OR COUNT(*) FILTER (WHERE r.rating <= p_bad_rating) > 0
    ORDER BY AVG(r.rating) ASC, COUNT(*) FILTER (WHERE r.rating <= p_bad_rating) DESC;
END;
$fn$;

REVOKE EXECUTE ON FUNCTION public.admin_business_review_stats(NUMERIC, SMALLINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_business_review_stats(NUMERIC, SMALLINT) TO authenticated;

NOTIFY pgrst, 'reload schema';
