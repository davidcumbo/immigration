-- HIMMIH Talent — more CV styles for the Professional Profile.
--
-- The CV page is drawn by the app from the same structured rows; a style is only a name the
-- member picks (src/talentProfile/styles.ts) and a colour. This widens the two allow-lists the
-- table already enforces: 27 styles (8 African, 6 European, 4 Canadian, 5 from the Americas and
-- the 4 HIMMIH originals) and 7 colours. Every value that was valid stays valid, so existing rows
-- pass the new checks unchanged; nothing else in the table, its functions or its policies moves.

alter table public.talent_profiles drop constraint if exists talent_profiles_template_id_check;
alter table public.talent_profiles add constraint talent_profiles_template_id_check check (template_id in (
  'af_heritage', 'af_kente', 'af_adinkra', 'af_adire', 'af_bogolan', 'af_ndebele', 'af_sahel', 'af_ubuntu',
  'eu_classic', 'eu_swiss', 'eu_french', 'eu_nordic', 'eu_iberian', 'eu_british',
  'ca_classic', 'ca_modern', 'ca_compact', 'ca_professional',
  'us_academic', 'us_modern', 'us_tech', 'us_creative', 'latam_classic',
  'classic_sidebar', 'modern', 'minimal', 'executive'
));

alter table public.talent_profiles drop constraint if exists talent_profiles_accent_check;
alter table public.talent_profiles add constraint talent_profiles_accent_check check (accent in (
  'blue', 'graphite', 'navy', 'teal', 'indigo', 'forest', 'earth'
));
