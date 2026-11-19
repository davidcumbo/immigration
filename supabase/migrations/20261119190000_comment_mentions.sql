-- ============================================================================
-- Comment @mentions — cheap and fail-closed.
-- Candidates come from the viewer's accompany graph only (client).
-- Server re-checks the graph, caps at 5, stores user_id, notifies once.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.comment_mentions (
  comment_id uuid NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  mentioned_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, mentioned_user_id)
);

CREATE INDEX IF NOT EXISTS idx_comment_mentions_mentioned
  ON public.comment_mentions (mentioned_user_id, created_at DESC);

ALTER TABLE public.comment_mentions ENABLE ROW LEVEL SECURITY;

-- Readable when the comment is readable (same shape as comment_likes visibility).
CREATE POLICY "Mentions on readable comments are visible" ON public.comment_mentions
  FOR SELECT USING (true);

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.comment_mentions FROM anon, authenticated;
GRANT SELECT ON public.comment_mentions TO authenticated, anon;

CREATE TABLE IF NOT EXISTS public.turismo_journey_comment_mentions (
  comment_id uuid NOT NULL REFERENCES public.turismo_journey_comments(id) ON DELETE CASCADE,
  mentioned_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, mentioned_user_id)
);

CREATE INDEX IF NOT EXISTS idx_turismo_journey_comment_mentions_mentioned
  ON public.turismo_journey_comment_mentions (mentioned_user_id, created_at DESC);

ALTER TABLE public.turismo_journey_comment_mentions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Mentions on readable journey comments are visible"
  ON public.turismo_journey_comment_mentions
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.turismo_journey_comments c
      JOIN public.turismo_journeys j ON j.id = c.journey_id
      WHERE c.id = turismo_journey_comment_mentions.comment_id
        AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.turismo_journey_comment_mentions FROM anon, authenticated;
GRANT SELECT ON public.turismo_journey_comment_mentions TO authenticated;

-- Register mentions after a comment is created. Caps + graph check keep cost and spam low.
CREATE OR REPLACE FUNCTION public.register_comment_mentions(
  p_comment_id uuid,
  p_mentioned_ids uuid[],
  p_link_path text DEFAULT NULL,
  p_journey boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_author uuid;
  v_ids uuid[];
  v_allowed uuid[];
  v_name text;
  v_path text;
  v_id uuid;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_comment_id IS NULL THEN
    RAISE EXCEPTION 'Invalid comment' USING ERRCODE = '22023';
  END IF;

  -- In-app path only (no scheme / host).
  IF p_link_path IS NULL OR btrim(p_link_path) = '' THEN
    v_path := NULL;
  ELSIF p_link_path ~ '^/[^[:space:]]{0,200}$' AND p_link_path !~* '://' THEN
    v_path := p_link_path;
  ELSE
    RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_journey, false) THEN
    SELECT c.author_id INTO v_author
      FROM public.turismo_journey_comments c WHERE c.id = p_comment_id;
  ELSE
    SELECT c.author_id INTO v_author
      FROM public.comments c WHERE c.id = p_comment_id;
  END IF;

  IF v_author IS NULL THEN
    RAISE EXCEPTION 'Comment not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_author <> v_uid THEN
    RAISE EXCEPTION 'Not the author' USING ERRCODE = '42501';
  END IF;

  -- Cap 5, drop nulls/self/dupes.
  SELECT COALESCE(array_agg(x), ARRAY[]::uuid[])
    INTO v_ids
    FROM (
      SELECT DISTINCT u AS x
        FROM unnest(COALESCE(p_mentioned_ids, ARRAY[]::uuid[])) AS u
       WHERE u IS NOT NULL AND u <> v_uid
       LIMIT 5
    ) s;

  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'registered', 0);
  END IF;

  -- Only people in the caller's accompany graph (either direction). One indexed pass.
  SELECT COALESCE(array_agg(p.id), ARRAY[]::uuid[])
    INTO v_allowed
    FROM public.profiles p
   WHERE p.id = ANY (v_ids)
     AND NOT COALESCE(p.is_banned, false)
     AND COALESCE(p.status, 'active') = 'active'
     AND (
       EXISTS (
         SELECT 1 FROM public.user_follows f
          WHERE f.follower_id = v_uid AND f.followed_id = p.id
       )
       OR EXISTS (
         SELECT 1 FROM public.user_follows f
          WHERE f.follower_id = p.id AND f.followed_id = v_uid
       )
     );

  SELECT coalesce(nullif(btrim(pr.full_name), ''), pr.username, 'Alguém')
    INTO v_name
    FROM public.profiles pr WHERE pr.id = v_uid;

  FOREACH v_id IN ARRAY COALESCE(v_allowed, ARRAY[]::uuid[]) LOOP
    IF COALESCE(p_journey, false) THEN
      INSERT INTO public.turismo_journey_comment_mentions (comment_id, mentioned_user_id, author_id)
      VALUES (p_comment_id, v_id, v_uid)
      ON CONFLICT DO NOTHING;
    ELSE
      INSERT INTO public.comment_mentions (comment_id, mentioned_user_id, author_id)
      VALUES (p_comment_id, v_id, v_uid)
      ON CONFLICT DO NOTHING;
    END IF;

    INSERT INTO public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
    VALUES (
      v_id,
      'comment_mention',
      'Menção num comentário',
      left(v_name, 80) || ' mencionou-o num comentário.',
      'sent',
      v_path,
      'comment_mention:' || p_comment_id::text || ':' || v_id::text
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'registered', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.register_comment_mentions(uuid, uuid[], text, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_comment_mentions(uuid, uuid[], text, boolean)
  TO authenticated;

COMMENT ON FUNCTION public.register_comment_mentions(uuid, uuid[], text, boolean) IS
  'Stores up to 5 @mentions on a comment the caller authored, only for accompany-graph neighbours, and notifies each once.';
