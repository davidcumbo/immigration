-- =====================================================================================
-- Polls (sondagens) are attached to posts. Their question text was never projected into
-- search_documents, so "melhor visto para Portugal" found nothing when that phrase lived
-- only on the poll. Append the live poll question (+ sondagem keywords) into the post's
-- searchable extra text, then re-project posts that currently have a poll.
-- =====================================================================================

DO $patch$
DECLARE
  v_def text := pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure);
  v_old text := $q$    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content,
             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao publicacoes post conteudo content',
                       array_to_string(coalesce(p.hashtags, '{}'::text[]), ' '), p.route_phrase,
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video videos youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem imagens photo image picture' END),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce((select pm.moderated_at from public.post_moderation pm where pm.post_id = p.id), p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;$q$;
  v_new text := $q$    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content,
             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao publicacoes post conteudo content',
                       array_to_string(coalesce(p.hashtags, '{}'::text[]), ' '), p.route_phrase,
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video videos youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem imagens photo image picture' END,
                       (SELECT concat_ws(' ', pl.question, 'sondagem sondagens enquete poll votacao')
                          FROM public.polls pl
                         WHERE pl.post_id = p.id
                         LIMIT 1)),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce((select pm.moderated_at from public.post_moderation pm where pm.post_id = p.id), p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;$q$;
BEGIN
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_project_entity post branch not found — projection drifted';
  END IF;
  v_def := replace(v_def, v_old, v_new);
  EXECUTE v_def;
END
$patch$;

-- Re-index every post that currently carries a poll so the question is searchable now.
DO $backfill$
DECLARE
  r record;
  n int := 0;
BEGIN
  FOR r IN
    SELECT DISTINCT post_id AS id
      FROM public.polls
     WHERE post_id IS NOT NULL
  LOOP
    PERFORM public.search_project_entity('post', r.id);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'reprojected % posts with polls', n;
END
$backfill$;
