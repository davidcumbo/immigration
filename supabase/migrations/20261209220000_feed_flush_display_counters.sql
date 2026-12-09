-- Feed display-counter flush from the edge (Redis → Postgres).
-- Service role / himmih_edge only. Never granted to anon/authenticated.
-- Applies GREATEST so a concurrent social_apply stamp cannot be overwritten downwards.

CREATE OR REPLACE FUNCTION public.feed_flush_display_counters(p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb;
  v_kind text;
  v_id uuid;
  v_value bigint;
  v_applied integer := 0;
BEGIN
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RETURN 0;
  END IF;

  FOR r IN SELECT value FROM jsonb_array_elements(p_rows)
  LOOP
    v_kind := r->>'kind';
    BEGIN
      v_id := (r->>'id')::uuid;
    EXCEPTION WHEN others THEN
      CONTINUE;
    END;
    BEGIN
      v_value := (r->>'value')::bigint;
    EXCEPTION WHEN others THEN
      CONTINUE;
    END;
    IF v_value IS NULL OR v_value < 0 OR v_value > 2000000000 THEN
      CONTINUE;
    END IF;

    IF v_kind = 'post_likes' THEN
      UPDATE public.posts
         SET likes_count = GREATEST(COALESCE(likes_count, 0), v_value::integer)
       WHERE id = v_id;
      IF FOUND THEN v_applied := v_applied + 1; END IF;
    ELSIF v_kind = 'post_comments' THEN
      UPDATE public.posts
         SET comments_count = GREATEST(COALESCE(comments_count, 0), v_value::integer)
       WHERE id = v_id;
      IF FOUND THEN v_applied := v_applied + 1; END IF;
    END IF;
    -- post_views: posts have no views_count column; reserved for a later surface.
  END LOOP;

  RETURN v_applied;
END;
$$;

REVOKE ALL ON FUNCTION public.feed_flush_display_counters(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.feed_flush_display_counters(jsonb) TO service_role;

COMMENT ON FUNCTION public.feed_flush_display_counters(jsonb) IS
  'Edge flush of Redis display counters into posts.likes_count / comments_count (GREATEST). service_role only.';
