-- =====================================================================================
-- Media-navigation queries ("Youtube", "Imagens", "Conteúdo", "vídeos") returned nothing,
-- even after the index was fully populated and hybrid retrieval was genuinely running.
--
-- ROOT CAUSE: these are FORMAT words, not topical ones. search_candidates_v1 (lexical) only
-- admits a row that has a real textual match (tsquery hit, LIKE, or trigram similarity) and
-- AI Search's semantic layer only surfaces a chunk whose embedding is close enough to the
-- query's. A short's caption or a post's content is about whatever the author wrote about -
-- "minha viagem a Lisboa" has no lexical or semantic relationship to the word "vídeo", even
-- though the short IS one. The projection never wrote that fact down anywhere searchable.
--
-- FIX, at the correct layer: posts already distinguish media kind structurally
-- (youtube_url vs image_url vs neither) and shorts are unconditionally short-form video.
-- Append that as literal, multilingual discovery text - the same technique the projection
-- already uses for category/city/country - so both retrieval tiers can find it. This is
-- data the platform already has, not inference; nothing here is a guess.
-- =====================================================================================

DO $patch$
DECLARE
  v_def  text := pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure);
  v_old_post text := $q$    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content, left(coalesce(p.content, ''), 3000),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce(p.moderated_at, p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;$q$;
  v_new_post text := $q$    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content,
             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao post conteudo content',
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video youtube video youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem photo image picture' END),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce(p.moderated_at, p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;$q$;
  v_old_short text := $q$    WHEN 'short' THEN
      SELECT s.author_user_id,
             s.status = 'published' AND s.moderation_status = 'approved'
               AND s.deleted_at IS NULL AND s.visibility = 'public',
             coalesce(nullif(btrim(s.caption), ''), 'Short'), s.caption,
             concat_ws(' ', s.category, c.name), s.category, c.name, s.language,
             '/shorts/' || s.id::text, s.created_at, coalesce(s.published_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_language, v_link, v_created, v_updated
        FROM public.shorts s
        LEFT JOIN public.countries c ON c.id = s.country_id
       WHERE s.id = p_entity_id;$q$;
  v_new_short text := $q$    WHEN 'short' THEN
      SELECT s.author_user_id,
             s.status = 'published' AND s.moderation_status = 'approved'
               AND s.deleted_at IS NULL AND s.visibility = 'public',
             coalesce(nullif(btrim(s.caption), ''), 'Short'), s.caption,
             concat_ws(' ', s.category, c.name, 'short shorts video vídeo vídeos reels curto'),
             s.category, c.name, s.language,
             '/shorts/' || s.id::text, s.created_at, coalesce(s.published_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_language, v_link, v_created, v_updated
        FROM public.shorts s
        LEFT JOIN public.countries c ON c.id = s.country_id
       WHERE s.id = p_entity_id;$q$;
  v_old_blog text := $q$    WHEN 'blog_post' THEN
      SELECT b.author_id, coalesce(b.is_published, false), b.title,
             coalesce(b.summary, left(coalesce(b.content, ''), 300)),
             concat_ws(' ', b.category, left(coalesce(b.content, ''), 3000)),
             b.category, b.cover_image,
             '/blog?slug=' || coalesce(b.slug, b.id::text), b.created_at, b.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.blog_posts b WHERE b.id = p_entity_id;$q$;
  v_new_blog text := $q$    WHEN 'blog_post' THEN
      SELECT b.author_id, coalesce(b.is_published, false), b.title,
             coalesce(b.summary, left(coalesce(b.content, ''), 300)),
             concat_ws(' ', b.category, left(coalesce(b.content, ''), 3000), 'artigo article conteudo content'),
             b.category, b.cover_image,
             '/blog?slug=' || coalesce(b.slug, b.id::text), b.created_at, b.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.blog_posts b WHERE b.id = p_entity_id;$q$;
BEGIN
  IF position(v_old_post IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_project_entity: post branch text not found - live definition has drifted, refusing a no-op patch';
  END IF;
  IF position(v_old_short IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_project_entity: short branch text not found - live definition has drifted, refusing a no-op patch';
  END IF;
  IF position(v_old_blog IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_project_entity: blog_post branch text not found - live definition has drifted, refusing a no-op patch';
  END IF;

  v_def := replace(v_def, v_old_post, v_new_post);
  v_def := replace(v_def, v_old_short, v_new_short);
  v_def := replace(v_def, v_old_blog, v_new_blog);

  EXECUTE v_def;
END;
$patch$;

DO $verify$
DECLARE v_def text := pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure);
BEGIN
  IF position('video youtube video youtube' IN v_def) = 0 THEN
    RAISE EXCEPTION 'verify failed: post branch media keywords missing after patch';
  END IF;
  IF position('short shorts video' IN v_def) = 0 THEN
    RAISE EXCEPTION 'verify failed: short branch media keywords missing after patch';
  END IF;
  IF position('artigo article conteudo' IN v_def) = 0 THEN
    RAISE EXCEPTION 'verify failed: blog_post branch media keywords missing after patch';
  END IF;
END;
$verify$;

-- Re-project existing rows of the three touched types so their search_text picks up the
-- new keywords. This bumps doc_version, which the existing outbox (doc_version vs
-- indexed_version) already treats as "needs re-indexing" - no new mechanism required.
DO $backfill$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.posts LOOP
    PERFORM public.search_project_entity('post', r.id);
  END LOOP;
  FOR r IN SELECT id FROM public.shorts LOOP
    PERFORM public.search_project_entity('short', r.id);
  END LOOP;
  FOR r IN SELECT id FROM public.blog_posts LOOP
    PERFORM public.search_project_entity('blog_post', r.id);
  END LOOP;
END;
$backfill$;
