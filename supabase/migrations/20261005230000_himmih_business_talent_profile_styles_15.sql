-- HIMMIH Talent — the CV style catalogue is cut to the 15 styles the editor offers.
--
-- 20261005220000 allowed 27 styles; the product keeps 15 (8 African, 2 European, 2 Canadian,
-- 2 from the Americas and the HIMMIH classic, which stays the default). The three earlier HIMMIH
-- layouts ('modern', 'minimal', 'executive') stay accepted because profiles may already use them
-- and the editor in a tab opened before this release still offers them; the app keeps rendering
-- them (src/talentProfile/styles.ts, `legacy`). The nine dropped styles were never offered by a
-- released editor. If a row used one, the new check fails and the migration rolls back as a
-- whole: no profile is changed by this file. Colours are unchanged.

alter table public.talent_profiles drop constraint if exists talent_profiles_template_id_check;
alter table public.talent_profiles add constraint talent_profiles_template_id_check check (template_id in (
  'af_heritage', 'af_kente', 'af_adinkra', 'af_adire', 'af_bogolan', 'af_ndebele', 'af_sahel', 'af_ubuntu',
  'eu_classic', 'eu_swiss',
  'ca_classic', 'ca_modern',
  'us_academic', 'us_modern',
  'classic_sidebar',
  'modern', 'minimal', 'executive'
));
