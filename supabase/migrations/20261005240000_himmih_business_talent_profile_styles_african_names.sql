-- HIMMIH Talent — the African CV styles take their own names as ids.
--
-- The eight African styles were redrawn (masks and eyes, elephants, imbondeiros, mud cloth, tribal
-- bands…), so the ids that named the first drafts' crafts (af_heritage, af_kente, …) no longer
-- describe them. They now match what members see: af_kitoko, af_panfilo, af_bakama, af_bekombe,
-- af_cumbo, af_nzau, af_baoba, af_dambo. No released editor ever offered the old ids, so no
-- profile uses them; if one did, the new check fails and the migration rolls back as a whole —
-- no profile is changed by this file. Everything else in the list is unchanged.

alter table public.talent_profiles drop constraint if exists talent_profiles_template_id_check;
alter table public.talent_profiles add constraint talent_profiles_template_id_check check (template_id in (
  'af_kitoko', 'af_panfilo', 'af_bakama', 'af_bekombe', 'af_cumbo', 'af_nzau', 'af_baoba', 'af_dambo',
  'eu_classic', 'eu_swiss',
  'ca_classic', 'ca_modern',
  'us_academic', 'us_modern',
  'classic_sidebar',
  'modern', 'minimal', 'executive'
));
