-- Capacity stress: put every approved non-YouTube post into the Home feed pool
-- (today ~14k, including viral/load-ramp weight). Cap raised to 20_000 so the
-- Worker can measure real ranking/cache pressure instead of a 400/1000 cut.

CREATE INDEX IF NOT EXISTS posts_approved_engagement_idx
  ON public.posts (
    ((coalesce(likes_count, 0) + 2 * coalesce(comments_count, 0) + 3 * coalesce(reposts_count, 0))) DESC,
    created_at DESC
  )
  WHERE status = 'approved' AND youtube_url IS NULL;

CREATE OR REPLACE FUNCTION public.feed_pool_posts(p_limit integer DEFAULT 20000)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id,
      'author_id', x.author_id,
      'business_id', x.business_id,
      'created_at', x.created_at,
      'likes_count', coalesce(x.likes_count, 0),
      'comments_count', coalesce(x.comments_count, 0),
      'reposts_count', coalesce(x.reposts_count, 0),
      'topics', coalesce(to_jsonb(t.topics), '[]'::jsonb),
      'country_id', t.country_id
    ) ORDER BY (coalesce(x.likes_count, 0)
                + 2 * coalesce(x.comments_count, 0)
                + 3 * coalesce(x.reposts_count, 0)) DESC,
               x.created_at DESC), '[]'::jsonb)
  FROM (
    SELECT po.id, po.author_id, po.business_id, po.created_at,
           po.likes_count, po.comments_count, po.reposts_count
      FROM public.posts po
     WHERE po.status = 'approved' AND po.youtube_url IS NULL
     ORDER BY (coalesce(po.likes_count, 0)
               + 2 * coalesce(po.comments_count, 0)
               + 3 * coalesce(po.reposts_count, 0)) DESC,
              po.created_at DESC
     LIMIT greatest(50, least(coalesce(p_limit, 20000), 20000))
  ) x
  LEFT JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = x.id;
$function$;

REVOKE ALL ON FUNCTION public.feed_pool_posts(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feed_pool_posts(integer) TO authenticated, service_role;

COMMENT ON FUNCTION public.feed_pool_posts(integer) IS
  'Home feed candidate pool: up to 20_000 approved non-YouTube posts (full capacity weight including viral). Viewer-independent; Worker ranks per viewer.';
