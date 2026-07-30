-- The Worker builds public media URLs from the request origin
-- (worker/index.ts: `${origin}/media/${key}`), so uploads made while the app was
-- served from immigration.edximmigration7.workers.dev stored that absolute origin.
-- The frontend now lives at immi7.pages.dev and the old workers.dev route has been
-- disabled, which left every historical image pointing at a dead host.
--
-- Re-point them at the current origin. New uploads already resolve correctly because
-- the request now arrives via the Pages project, so `origin` is immi7.pages.dev.

DO $$
DECLARE
  old_origin CONSTANT text := 'https://immigration.edximmigration7.workers.dev';
  new_origin CONSTANT text := 'https://immi7.pages.dev';
  t record;
BEGIN
  FOR t IN
    SELECT table_name, column_name FROM (VALUES
      ('accommodation_photos', 'url'),
      ('messages',             'media_url'),
      ('publicity_screens',    'media_url'),
      ('business_profiles',    'logo_url'),
      ('business_profiles',    'cover_url'),
      ('advertisements',       'image_url'),
      ('turismo_journey_steps','media_url'),
      ('profiles',             'avatar_url'),
      ('posts',                'image_url'),
      ('admin_user_messages',  'image_url'),
      ('turismo_journeys',     'media_url'),
      ('market_items',         'image')
    ) AS v(table_name, column_name)
  LOOP
    EXECUTE format(
      'UPDATE public.%I SET %I = replace(%I, %L, %L) WHERE %I LIKE %L',
      t.table_name, t.column_name, t.column_name, old_origin, new_origin,
      t.column_name, '%' || old_origin || '%'
    );
  END LOOP;
END $$;
