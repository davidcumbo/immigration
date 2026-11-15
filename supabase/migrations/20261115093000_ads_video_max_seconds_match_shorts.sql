-- Align advertiser video length with platform Shorts (180 s), and keep the
-- thumbnail (poster) requirement documented on the setting.

update public.ads_settings
   set value = '180'::jsonb,
       description = 'Maximum sponsored video duration in seconds (same ceiling as Shorts). Every video must also have a thumbnail (poster image asset).'
 where key = 'creative.video_max_seconds';

insert into public.ads_settings (key, value, is_public, description)
values (
  'creative.video_max_seconds',
  '180'::jsonb,
  true,
  'Maximum sponsored video duration in seconds (same ceiling as Shorts). Every video must also have a thumbnail (poster image asset).'
)
on conflict (key) do update
  set value = excluded.value,
      description = excluded.description;
