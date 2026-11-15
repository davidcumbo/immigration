-- Stories ads: show more often in the tray (after every 2 author groups instead of 4).
-- Paired with client buildStorySlides short-tray guarantee (single-author feed cards).
UPDATE public.ads_settings
SET value = '2'::jsonb, updated_at = now()
WHERE key = 'delivery.stories_after_groups'
  AND value IS DISTINCT FROM '2'::jsonb;
