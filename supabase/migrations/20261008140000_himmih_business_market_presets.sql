-- HIMMIH BUY: the listing form's six ready-made covers ("Usar Preset"), as the form on immitrip.com
-- offered them before the shop moved to HIMMIH Business (owner, 2026-10-08: the Business form must
-- be exactly the old one). A product's cover is either a photo uploaded for THIS organization
-- (worker /api/biz/market/image) or one of these URLs — nothing else is stored.
--
-- The list lives here; src/market/vocabulary.ts mirrors it for the form. The save RPC is patched in
-- place (read → substitute → assert) so that everything else in it stays exactly as
-- 20261008120000_himmih_business_market.sql defined it.

create or replace function public.market_preset_images()
returns text[]
language sql immutable parallel safe
set search_path = pg_catalog
as $$
  select array[
    'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=600',
    'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?q=80&w=600',
    'https://images.unsplash.com/photo-1507679799987-c73779587ccf?q=80&w=600',
    'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?q=80&w=600',
    'https://images.unsplash.com/photo-1523275335684-37898b6baf30?q=80&w=600',
    'https://images.unsplash.com/photo-1549298916-b41d501d3772?q=80&w=600'
  ]::text[];
$$;

/** A cover the shop may put on a product: its own upload, or one of the presets. */
create or replace function public.market_image_allowed(p_org_id uuid, p_image text)
returns boolean
language sql immutable parallel safe
set search_path = pg_catalog, public
as $$
  select p_org_id is not null and p_image is not null and (
    p_image ~ ('^/media/market-listings/' || p_org_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
    or p_image = any (public.market_preset_images())
  );
$$;

-- Only the SECURITY DEFINER RPC calls these (like market_text): no API role may execute them.
revoke all on function public.market_preset_images() from public, anon, authenticated;
revoke all on function public.market_image_allowed(uuid, text) from public, anon, authenticated;

-- business_market_save_listing: the one-line photo rule becomes the helper above. The patch refuses
-- to run unless it finds that exact line exactly once, and checks what landed. Already patched
-- (a re-run): nothing to do.
do $patch$
declare
  v_def text;
  v_old constant text := $old$v_image !~ ('^/media/market-listings/' || p_org_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')$old$;
  v_new constant text := 'not public.market_image_allowed(p_org_id, v_image)';
  v_hits integer;
begin
  v_def := pg_get_functiondef('public.business_market_save_listing(uuid, uuid, jsonb)'::regprocedure);
  if v_def ~ 'not public\.market_image_allowed\(p_org_id, v_image\)' and v_def !~ 'market-listings/' then
    raise notice 'business_market_save_listing already accepts the preset covers; nothing to patch';
    return;
  end if;
  v_hits := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  if v_hits <> 1 then
    raise exception 'business_market_save_listing: expected the photo rule exactly once, found % — not patched', v_hits;
  end if;
  execute replace(v_def, v_old, v_new);
  v_def := pg_get_functiondef('public.business_market_save_listing(uuid, uuid, jsonb)'::regprocedure);
  if v_def !~ 'not public\.market_image_allowed\(p_org_id, v_image\)' or v_def ~ 'market-listings/'
     or v_def !~ 'SECURITY DEFINER' or v_def !~ 'search_path' then
    raise exception 'business_market_save_listing: the patch did not land as expected';
  end if;
end
$patch$;
