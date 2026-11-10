-- Additional navigational AIMA section seeds (no invented eligibility/fees/forms).
-- Lexical RAG can cite these official portal anchors; consultants supersede with reviewed text.

INSERT INTO public.panfilo_regulatory_sections (
  id, version_id, section_anchor, heading, body_text, body_hash
) VALUES
(
  'a1000000-0000-4000-8000-000000000011',
  'a1000000-0000-4000-8000-000000000002',
  'study',
  'Portugal study procedures (official portal)',
  'For study-related residence and visa procedures in Portugal, open the official AIMA portal '
  || 'and follow the study / student pathways published there. This seed does not list required '
  || 'documents, fees or timelines. Panfilo never predicts visa approval.',
  'seed-pt-aima-study-nav-2026-11'
),
(
  'a1000000-0000-4000-8000-000000000012',
  'a1000000-0000-4000-8000-000000000002',
  'work',
  'Portugal work procedures (official portal)',
  'For work and professional activity procedures in Portugal, confirm the current official path on '
  || 'the AIMA portal. Do not invent employer letters, salaries or quotas from this seed. '
  || 'Panfilo never predicts visa approval.',
  'seed-pt-aima-work-nav-2026-11'
),
(
  'a1000000-0000-4000-8000-000000000013',
  'a1000000-0000-4000-8000-000000000002',
  'family',
  'Portugal family reunification (official portal)',
  'For family reunification procedures in Portugal, use the official AIMA guidance only. '
  || 'This seed is navigational and does not define dependency rules or evidence lists. '
  || 'Panfilo never predicts visa approval.',
  'seed-pt-aima-family-nav-2026-11'
),
(
  'a1000000-0000-4000-8000-000000000014',
  'a1000000-0000-4000-8000-000000000002',
  'residence',
  'Portugal residence procedures (official portal)',
  'For residence titles and renewals in Portugal, consult the official AIMA portal pages. '
  || 'This seed does not invent forms, biometrics steps or decision times. '
  || 'Panfilo never predicts visa approval.',
  'seed-pt-aima-residence-nav-2026-11'
)
ON CONFLICT (id) DO NOTHING;
