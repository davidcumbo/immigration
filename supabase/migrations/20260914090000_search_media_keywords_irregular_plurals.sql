-- =====================================================================================
-- Follow-up to 20260912150000: live verification against the fully re-indexed AI Search
-- instance showed "Youtube", "Conteudo", "Fotos" and "Shorts" now return real results, but
-- "Imagens" and "Publicacoes" still came back empty (vector_result_count 0, keyword_
-- result_count 0).
--
-- ROOT CAUSE: the AI Search keyword index applies simple suffix stripping (a bare
-- trailing 's' - "foto"/"fotos" matched fine), but Portuguese pluralizes "imagem" and
-- "publicacao" irregularly (imagem -> imagens, m to ns; publicacao -> publicacoes, cao to
-- coes), so neither plural reduces to the singular form already projected. The singular
-- alone was never going to be found by the plural query. Add the plural explicitly rather
-- than depend on stemming behaviour we do not control.
-- =====================================================================================

DO $patch$
DECLARE
  v_def  text := pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure);
  v_old text := $q$             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao post conteudo content',
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video youtube video youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem photo image picture' END),$q$;
  v_new text := $q$             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao publicacoes post conteudo content',
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video videos youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem imagens photo image picture' END),$q$;
BEGIN
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_project_entity: post branch media-keyword text not found - live definition has drifted, refusing a no-op patch';
  END IF;

  v_def := replace(v_def, v_old, v_new);
  EXECUTE v_def;
END;
$patch$;

DO $verify$
DECLARE v_def text := pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure);
BEGIN
  IF position('publicacao publicacoes' IN v_def) = 0 THEN
    RAISE EXCEPTION 'verify failed: publicacoes plural missing after patch';
  END IF;
  IF position('imagem imagens' IN v_def) = 0 THEN
    RAISE EXCEPTION 'verify failed: imagens plural missing after patch';
  END IF;
END;
$verify$;

-- Re-project existing posts so their search_text picks up the corrected keywords. This
-- bumps doc_version, which the outbox already treats as "needs re-indexing".
DO $backfill$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.posts LOOP
    PERFORM public.search_project_entity('post', r.id);
  END LOOP;
END;
$backfill$;
