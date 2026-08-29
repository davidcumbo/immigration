-- Turismo stories: enforce expiry at the source.
--
-- `get_paginated_turismo_posts` — the SECURITY DEFINER RPC behind every story surface
-- (the coverflow strip, the /turismo grid, and the feed's experiences card) — had no
-- expiry predicate at all. Verified against the live function definition (pg_get_functiondef),
-- not assumed: it returned every row in created_at order regardless of `expires_at`, forever.
--
-- src/lib/storyExpiry.ts already filters this client-side (isStoryActive /
-- filterActiveStories) because those same queries are on the TanStack Query persistence
-- allowlist, so a restored localStorage snapshot could keep painting a story that expired
-- while the tab was closed. That client-side filter stays — it is what protects an
-- already-cached page — but it was only ever a mitigation for one symptom. The RPC itself handing
-- out expired rows on a FRESH request, to every authenticated caller, on every app load, was
-- the actual defect, and Phase 4 explicitly deferred deciding on it rather than silently
-- dropping it.
--
-- Verified live before writing this predicate: `expires_at` is nullable, defaults to
-- `now() + 2 days`, and every one of the 7 live rows today is non-null and still active
-- (none already expired, none NULL). NULL is kept as "never expires" — matching the column's
-- nullability, the existing default-based convention, and exactly what isStoryActive() already
-- treats NULL as client-side. This is a pure narrowing of an existing SELECT: same return
-- shape, same grants (authenticated + service_role only; this RPC has never been anon-reachable),
-- no signature change.
CREATE OR REPLACE FUNCTION public.get_paginated_turismo_posts(p_cursor timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 10)
 RETURNS TABLE(id uuid, user_id uuid, media_url text, description text, created_at timestamp with time zone, expires_at timestamp with time zone, reactions_count integer, views_count integer, full_name text, avatar_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
    RETURN QUERY
    SELECT
        tp.id, tp.user_id, tp.media_url, tp.description, tp.created_at, tp.expires_at,
        tp.reactions_count, tp.views_count,
        p.full_name, p.avatar_url
    FROM public.turismo_posts tp
    LEFT JOIN public.profiles p ON p.id = tp.user_id
    WHERE (p_cursor IS NULL OR tp.created_at < p_cursor)
      AND (tp.expires_at IS NULL OR tp.expires_at > now())
    ORDER BY tp.created_at DESC
    LIMIT p_limit;
END;
$function$;

NOTIFY pgrst, 'reload schema';
