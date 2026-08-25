-- Keep the aggregate story counter aligned with the owner-visible viewer list.
-- Anonymous opens and the owner's own previews cannot produce an identifiable
-- person, so they must not inflate the number shown above that list.

CREATE OR REPLACE FUNCTION public.increment_turismo_views(post_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_owner_id uuid;
  v_viewer_id uuid := auth.uid();
BEGIN
  SELECT tp.user_id
  INTO v_owner_id
  FROM public.turismo_posts tp
  WHERE tp.id = increment_turismo_views.post_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_viewer_id IS NOT NULL AND v_viewer_id IS DISTINCT FROM v_owner_id THEN
    INSERT INTO public.turismo_post_views (post_id, viewer_id)
    VALUES (increment_turismo_views.post_id, v_viewer_id)
    ON CONFLICT (post_id, viewer_id)
    DO UPDATE SET viewed_at = now();
  END IF;

  UPDATE public.turismo_posts tp
  SET views_count = (
    SELECT count(*)::integer
    FROM public.turismo_post_views v
    WHERE v.post_id = increment_turismo_views.post_id
  )
  WHERE tp.id = increment_turismo_views.post_id;
END;
$$;

-- Historical raw opens have no associated identity and cannot be presented as
-- people. Reconcile them once so every displayed count matches its list.
UPDATE public.turismo_posts tp
SET views_count = (
  SELECT count(*)::integer
  FROM public.turismo_post_views v
  WHERE v.post_id = tp.id
)
WHERE tp.views_count IS DISTINCT FROM (
  SELECT count(*)::integer
  FROM public.turismo_post_views v
  WHERE v.post_id = tp.id
);