-- Country pages are /countries/<iso2>. Search indexed UUID paths and CountryDetailPage
-- correctly refused them ("não existe na lista ISO").

DO $patch$
DECLARE
  v_def text := pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure);
  v_old text := $old$WHEN 'country' THEN
      SELECT true, c.name, c.name, '/countries/' || c.id::text
        INTO v_visible, v_title, v_country, v_link
        FROM public.countries c WHERE c.id = p_entity_id;$old$;
  v_new text := $new$WHEN 'country' THEN
      SELECT true, c.name, c.name, '/countries/' || lower(pc.iso2)
        INTO v_visible, v_title, v_country, v_link
        FROM public.countries c
        JOIN public.path_country_codes pc ON pc.country_id = c.id
       WHERE c.id = p_entity_id;$new$;
BEGIN
  IF position(v_old in v_def) = 0 THEN
    IF position('lower(pc.iso2)' in v_def) > 0 THEN
      RAISE NOTICE 'search_project_entity country links already use iso2';
    ELSE
      RAISE EXCEPTION 'search_project_entity country branch not found; refusing patch';
    END IF;
  ELSE
    v_def := replace(v_def, v_old, v_new);
    EXECUTE v_def;
  END IF;
END
$patch$;

UPDATE public.search_documents d
   SET link_path = '/countries/' || lower(pc.iso2)
  FROM public.path_country_codes pc
 WHERE d.entity_type = 'country'
   AND d.entity_id = pc.country_id
   AND d.link_path IS DISTINCT FROM ('/countries/' || lower(pc.iso2));
