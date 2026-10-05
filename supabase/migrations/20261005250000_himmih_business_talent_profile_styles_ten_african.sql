-- HIMMIH Talent — ten African CV styles within the 15 offered.
--
-- The product names ten African styles (Panfilo, Bekombe, Cumbo, Lenvo, Dambo, Empunú, Baoba,
-- Kitoko, Nzau, Bakama) and keeps the catalogue at 15, so Lenvo ('af_lenvo') and Empunú
-- ('af_empunu') join, and 'ca_modern' and 'us_academic' leave. Neither leaving style was ever
-- offered by a released editor, so no profile uses them; if one did, the new check fails and the
-- migration rolls back as a whole — no profile is changed by this file. The HIMMIH default and the
-- three earlier HIMMIH layouts stay accepted.

alter table public.talent_profiles drop constraint if exists talent_profiles_template_id_check;
alter table public.talent_profiles add constraint talent_profiles_template_id_check check (template_id in (
  'af_panfilo', 'af_bekombe', 'af_cumbo', 'af_lenvo', 'af_dambo', 'af_empunu', 'af_baoba', 'af_kitoko', 'af_nzau', 'af_bakama',
  'eu_classic', 'eu_swiss',
  'ca_classic',
  'us_modern',
  'classic_sidebar',
  'modern', 'minimal', 'executive'
));
