-- ============================================================================
-- Group-chat @mentions — same cheap shape as comment mentions.
-- Candidates = group members only (client). Server re-checks membership, caps at 5.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.message_mentions (
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  mentioned_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, mentioned_user_id)
);

CREATE INDEX IF NOT EXISTS idx_message_mentions_mentioned
  ON public.message_mentions (mentioned_user_id, created_at DESC);

ALTER TABLE public.message_mentions ENABLE ROW LEVEL SECURITY;

-- Readable when the message is readable (group members see group messages).
CREATE POLICY "Mentions on readable messages are visible" ON public.message_mentions
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.messages m
      WHERE m.id = message_mentions.message_id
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
  ON public.message_mentions FROM anon, authenticated;
GRANT SELECT ON public.message_mentions TO authenticated;

CREATE OR REPLACE FUNCTION public.register_message_mentions(
  p_message_id uuid,
  p_mentioned_ids uuid[],
  p_link_path text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sender uuid;
  v_group uuid;
  v_anonymous boolean;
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
  IF p_message_id IS NULL THEN
    RAISE EXCEPTION 'Invalid message' USING ERRCODE = '22023';
  END IF;

  IF p_link_path IS NULL OR btrim(p_link_path) = '' THEN
    v_path := NULL;
  ELSIF p_link_path ~ '^/[^[:space:]]{0,200}$' AND p_link_path !~* '://' THEN
    v_path := p_link_path;
  ELSE
    RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
  END IF;

  SELECT m.sender_id, m.group_id, COALESCE(m.is_anonymous, false)
    INTO v_sender, v_group, v_anonymous
    FROM public.messages m
   WHERE m.id = p_message_id;

  IF v_sender IS NULL THEN
    RAISE EXCEPTION 'Message not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_sender <> v_uid THEN
    RAISE EXCEPTION 'Not the author' USING ERRCODE = '42501';
  END IF;
  -- Anonymous posts must not notify (would leak the real sender via the notice).
  IF v_anonymous THEN
    RETURN jsonb_build_object('ok', true, 'registered', 0);
  END IF;
  IF v_group IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'registered', 0);
  END IF;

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

  -- Only current members of the same group. One indexed pass.
  SELECT COALESCE(array_agg(p.id), ARRAY[]::uuid[])
    INTO v_allowed
    FROM public.profiles p
   WHERE p.id = ANY (v_ids)
     AND NOT COALESCE(p.is_banned, false)
     AND COALESCE(p.status, 'active') = 'active'
     AND EXISTS (
       SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = v_group AND gm.user_id = p.id
     );

  SELECT coalesce(nullif(btrim(pr.full_name), ''), pr.username, 'Alguém')
    INTO v_name
    FROM public.profiles pr WHERE pr.id = v_uid;

  FOREACH v_id IN ARRAY COALESCE(v_allowed, ARRAY[]::uuid[]) LOOP
    INSERT INTO public.message_mentions (message_id, mentioned_user_id, author_id)
    VALUES (p_message_id, v_id, v_uid)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
    VALUES (
      v_id,
      'message_mention',
      'Menção no chat do grupo',
      left(v_name, 80) || ' mencionou-o numa mensagem.',
      'sent',
      v_path,
      'message_mention:' || p_message_id::text || ':' || v_id::text
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'registered', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.register_message_mentions(uuid, uuid[], text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_message_mentions(uuid, uuid[], text)
  TO authenticated;

COMMENT ON FUNCTION public.register_message_mentions(uuid, uuid[], text) IS
  'Stores up to 5 @mentions on a group message the caller sent, only for current group members, and notifies each once.';
