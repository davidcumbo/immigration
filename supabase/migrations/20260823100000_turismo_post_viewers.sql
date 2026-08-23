-- Story owners can already see an aggregate views_count, but not who viewed.
-- This adds per-viewer tracking (one row per unique viewer, upserted so a
-- re-open just bumps viewed_at rather than piling up duplicates) and a
-- SECURITY DEFINER lookup restricted to the story's own owner, mirroring the
-- get_nearby_turismo_stories/get_paginated_turismo_posts pattern of joining
-- profiles server-side with a fixed column list rather than exposing the raw
-- table to PostgREST.

CREATE TABLE IF NOT EXISTS public.turismo_post_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.turismo_posts(id) ON DELETE CASCADE,
  viewer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, viewer_id)
);

CREATE INDEX IF NOT EXISTS idx_turismo_post_views_post_viewed
  ON public.turismo_post_views (post_id, viewed_at DESC);

ALTER TABLE public.turismo_post_views ENABLE ROW LEVEL SECURITY;

-- No policies: this table is never queried directly through PostgREST, only
-- through the two SECURITY DEFINER functions below, which bypass RLS as their
-- owning role. RLS stays enabled anyway as a backstop, and every grant is
-- revoked from anon/authenticated below (this project's default privileges
-- grant ALL on new tables otherwise — see the earlier turismo_journeys
-- migration's note on the same gotcha).
REVOKE ALL ON public.turismo_post_views FROM PUBLIC, anon, authenticated;

-- Records the viewer alongside the existing raw open-counter. Skips logged-out
-- visitors (no auth.uid()) and the post's own owner (opening your own story
-- isn't "a viewer" of it) — everything else about the function is unchanged.
CREATE OR REPLACE FUNCTION public.increment_turismo_views(post_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_owner_id uuid;
BEGIN
  UPDATE public.turismo_posts
  SET views_count = views_count + 1
  WHERE id = increment_turismo_views.post_id
  RETURNING user_id INTO v_owner_id;

  IF auth.uid() IS NOT NULL AND auth.uid() IS DISTINCT FROM v_owner_id THEN
    INSERT INTO public.turismo_post_views (post_id, viewer_id)
    VALUES (increment_turismo_views.post_id, auth.uid())
    ON CONFLICT (post_id, viewer_id) DO UPDATE SET viewed_at = now();
  END IF;
END;
$$;

-- Grants on increment_turismo_views are left exactly as they already are
-- (authenticated only, per 20260515000000_restrict_all_to_authenticated.sql
-- revoking anon's EXECUTE) — this migration only changes the function body.

CREATE OR REPLACE FUNCTION public.get_turismo_post_viewers(p_post_id uuid)
RETURNS TABLE (
  viewer_id uuid,
  viewed_at timestamptz,
  full_name text,
  avatar_url text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT v.viewer_id, v.viewed_at, p.full_name, p.avatar_url
  FROM public.turismo_post_views v
  JOIN public.profiles p ON p.id = v.viewer_id
  WHERE v.post_id = p_post_id
    AND EXISTS (
      SELECT 1 FROM public.turismo_posts tp
      WHERE tp.id = p_post_id AND tp.user_id = auth.uid()
    )
  ORDER BY v.viewed_at DESC
  LIMIT 200;
$$;

REVOKE ALL ON FUNCTION public.get_turismo_post_viewers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_turismo_post_viewers(uuid) TO authenticated;
