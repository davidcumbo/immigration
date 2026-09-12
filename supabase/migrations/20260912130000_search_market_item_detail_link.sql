-- =====================================================================================
-- Unified search, correction: market_item now links to its own detail page.
--
-- A dedicated /market/:id page replaced the modal that used to be the only way to view one
-- listing (src/pages/MarketPage.tsx). Both places that hand out a market_item's link -
-- the registry (search_project_entity) and the hydration RPC (search_hydrate_v1) - hardcoded
-- the bare '/market' list route, because that was the only route that existed when the
-- projection was built. A market_item search result therefore opened the general browse
-- tab with no way to reach the specific listing, exactly the kind of stale-link everything
-- else in this feature (job/accommodation/event/etc.) already avoided by carrying the id.
--
-- Applied as read-substitute-assert patches, not re-typed function bodies: each function is
-- ~150-300 lines and exactly one literal changes in each.
-- =====================================================================================

DO $patch_registry$
DECLARE
  v_def text;
  v_old CONSTANT text := 'm.category, m.image, ''/market'', m.created_at,';
  v_new CONSTANT text := 'm.category, m.image, ''/market/'' || m.id::text, m.created_at,';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'search_project_entity'
     AND pg_get_function_identity_arguments(p.oid) = 'p_entity_type text, p_entity_id uuid';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'search_project_entity(text, uuid) not found - cannot patch';
  END IF;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_project_entity does not contain the expected market_item link literal, refusing a no-op patch';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
END;
$patch_registry$;

DO $patch_hydration$
DECLARE
  v_def text;
  v_old CONSTANT text := E'''/market'', NULL, m.category, m.created_at,';
  v_new CONSTANT text := E'''/market/'' || m.id::text, NULL, m.category, m.created_at,';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'search_hydrate_v1'
     AND pg_get_function_identity_arguments(p.oid) = 'p_candidates jsonb';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'search_hydrate_v1(jsonb) not found - cannot patch';
  END IF;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_hydrate_v1 does not contain the expected market_item link literal, refusing a no-op patch';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
END;
$patch_hydration$;

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname='public' AND p.proname='search_project_entity'
       AND p.prosrc LIKE '%''/market/'' || m.id::text%'
  ) THEN
    RAISE EXCEPTION 'search_project_entity did not end up in the expected state';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname='public' AND p.proname='search_hydrate_v1'
       AND p.prosecdef = false
       AND p.prosrc LIKE '%''/market/'' || m.id::text%'
  ) THEN
    RAISE EXCEPTION 'search_hydrate_v1 did not end up in the expected state';
  END IF;
END;
$verify$;

-- Re-project every existing market_item so its already-indexed link_path is corrected
-- immediately rather than waiting for the next unrelated write to that row.
SELECT public.search_project_entity('market_item', m.id) FROM public.market_items m;

NOTIFY pgrst, 'reload schema';
