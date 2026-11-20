-- ============================================================================
-- Group-chat @mentions: only people who already posted in the same tema
-- (non-anonymous), not every group member.
-- ============================================================================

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
  v_topic uuid;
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

  SELECT m.sender_id, m.group_id, m.topic_id, COALESCE(m.is_anonymous, false)
    INTO v_sender, v_group, v_topic, v_anonymous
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

  -- Current members who already participated in this same tema (posted,
  -- non-anonymous). The general channel is topic_id IS NULL.
  SELECT COALESCE(array_agg(p.id), ARRAY[]::uuid[])
    INTO v_allowed
    FROM public.profiles p
   WHERE p.id = ANY (v_ids)
     AND NOT COALESCE(p.is_banned, false)
     AND COALESCE(p.status, 'active') = 'active'
     AND EXISTS (
       SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = v_group AND gm.user_id = p.id
     )
     AND EXISTS (
       SELECT 1 FROM public.messages prior
        WHERE prior.group_id = v_group
          AND prior.sender_id = p.id
          AND COALESCE(prior.is_anonymous, false) = false
          AND (
            (v_topic IS NULL AND prior.topic_id IS NULL)
            OR (v_topic IS NOT NULL AND prior.topic_id = v_topic)
          )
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

COMMENT ON FUNCTION public.register_message_mentions(uuid, uuid[], text) IS
  'Stores up to 5 @mentions on a group message the caller sent, only for current members who already posted in the same topic, and notifies each once.';
