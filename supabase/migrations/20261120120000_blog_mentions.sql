-- ============================================================================
-- Blog-article mentions in comments and group chat (&slug → green link).
-- Published blog_posts only; no notifications (articles are not people).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.comment_blog_mentions (
  comment_id uuid NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  article_id uuid NOT NULL REFERENCES public.blog_posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, article_id)
);

CREATE INDEX IF NOT EXISTS idx_comment_blog_mentions_article
  ON public.comment_blog_mentions (article_id, created_at DESC);

ALTER TABLE public.comment_blog_mentions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Blog mentions on readable comments are visible"
  ON public.comment_blog_mentions FOR SELECT USING (true);

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.comment_blog_mentions FROM anon, authenticated;
GRANT SELECT ON public.comment_blog_mentions TO authenticated, anon;

CREATE TABLE IF NOT EXISTS public.turismo_journey_comment_blog_mentions (
  comment_id uuid NOT NULL REFERENCES public.turismo_journey_comments(id) ON DELETE CASCADE,
  article_id uuid NOT NULL REFERENCES public.blog_posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, article_id)
);

CREATE INDEX IF NOT EXISTS idx_turismo_journey_comment_blog_mentions_article
  ON public.turismo_journey_comment_blog_mentions (article_id, created_at DESC);

ALTER TABLE public.turismo_journey_comment_blog_mentions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Blog mentions on readable journey comments are visible"
  ON public.turismo_journey_comment_blog_mentions
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.turismo_journey_comments c
      JOIN public.turismo_journeys j ON j.id = c.journey_id
      WHERE c.id = turismo_journey_comment_blog_mentions.comment_id
        AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.turismo_journey_comment_blog_mentions FROM anon, authenticated;
GRANT SELECT ON public.turismo_journey_comment_blog_mentions TO authenticated;

CREATE TABLE IF NOT EXISTS public.message_blog_mentions (
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  article_id uuid NOT NULL REFERENCES public.blog_posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, article_id)
);

CREATE INDEX IF NOT EXISTS idx_message_blog_mentions_article
  ON public.message_blog_mentions (article_id, created_at DESC);

ALTER TABLE public.message_blog_mentions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Blog mentions on readable messages are visible"
  ON public.message_blog_mentions
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.messages m
      WHERE m.id = message_blog_mentions.message_id
        AND (
          m.sender_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.group_members gm
             WHERE gm.group_id = m.group_id AND gm.user_id = auth.uid()
          )
        )
    )
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.message_blog_mentions FROM anon, authenticated;
GRANT SELECT ON public.message_blog_mentions TO authenticated;

CREATE OR REPLACE FUNCTION public.register_comment_blog_mentions(
  p_comment_id uuid,
  p_article_ids uuid[],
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
  v_id uuid;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_comment_id IS NULL THEN
    RAISE EXCEPTION 'Invalid comment' USING ERRCODE = '22023';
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

  SELECT COALESCE(array_agg(x), ARRAY[]::uuid[])
    INTO v_ids
    FROM (
      SELECT DISTINCT u AS x
        FROM unnest(COALESCE(p_article_ids, ARRAY[]::uuid[])) AS u
       WHERE u IS NOT NULL
       LIMIT 5
    ) s;

  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'registered', 0);
  END IF;

  SELECT COALESCE(array_agg(b.id), ARRAY[]::uuid[])
    INTO v_allowed
    FROM public.blog_posts b
   WHERE b.id = ANY (v_ids)
     AND COALESCE(b.is_published, false) = true;

  FOREACH v_id IN ARRAY COALESCE(v_allowed, ARRAY[]::uuid[]) LOOP
    IF COALESCE(p_journey, false) THEN
      INSERT INTO public.turismo_journey_comment_blog_mentions (comment_id, article_id, author_id)
      VALUES (p_comment_id, v_id, v_uid)
      ON CONFLICT DO NOTHING;
    ELSE
      INSERT INTO public.comment_blog_mentions (comment_id, article_id, author_id)
      VALUES (p_comment_id, v_id, v_uid)
      ON CONFLICT DO NOTHING;
    END IF;
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'registered', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.register_comment_blog_mentions(uuid, uuid[], boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_comment_blog_mentions(uuid, uuid[], boolean)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.register_message_blog_mentions(
  p_message_id uuid,
  p_article_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sender uuid;
  v_anonymous boolean;
  v_ids uuid[];
  v_allowed uuid[];
  v_id uuid;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_message_id IS NULL THEN
    RAISE EXCEPTION 'Invalid message' USING ERRCODE = '22023';
  END IF;

  SELECT m.sender_id, COALESCE(m.is_anonymous, false)
    INTO v_sender, v_anonymous
    FROM public.messages m
   WHERE m.id = p_message_id;

  IF v_sender IS NULL THEN
    RAISE EXCEPTION 'Message not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_sender <> v_uid THEN
    RAISE EXCEPTION 'Not the author' USING ERRCODE = '42501';
  END IF;
  IF v_anonymous THEN
    RETURN jsonb_build_object('ok', true, 'registered', 0);
  END IF;

  SELECT COALESCE(array_agg(x), ARRAY[]::uuid[])
    INTO v_ids
    FROM (
      SELECT DISTINCT u AS x
        FROM unnest(COALESCE(p_article_ids, ARRAY[]::uuid[])) AS u
       WHERE u IS NOT NULL
       LIMIT 5
    ) s;

  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'registered', 0);
  END IF;

  SELECT COALESCE(array_agg(b.id), ARRAY[]::uuid[])
    INTO v_allowed
    FROM public.blog_posts b
   WHERE b.id = ANY (v_ids)
     AND COALESCE(b.is_published, false) = true;

  FOREACH v_id IN ARRAY COALESCE(v_allowed, ARRAY[]::uuid[]) LOOP
    INSERT INTO public.message_blog_mentions (message_id, article_id, author_id)
    VALUES (p_message_id, v_id, v_uid)
    ON CONFLICT DO NOTHING;
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'registered', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.register_message_blog_mentions(uuid, uuid[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_message_blog_mentions(uuid, uuid[])
  TO authenticated;

COMMENT ON FUNCTION public.register_comment_blog_mentions(uuid, uuid[], boolean) IS
  'Stores up to 5 published blog article mentions on a comment the caller wrote.';
COMMENT ON FUNCTION public.register_message_blog_mentions(uuid, uuid[]) IS
  'Stores up to 5 published blog article mentions on a group message the caller sent.';
