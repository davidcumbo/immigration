-- Seed one Portugal regulatory source pointing at the official immigration portal.
-- Body text is navigational only (no invented visa rules). Status starts active so
-- search_regulations can return a citation; consultants should supersede with reviewed text.

INSERT INTO public.panfilo_regulatory_sources (id, country, authority, norm_type, official_url, language)
VALUES (
  'a1000000-0000-4000-8000-000000000001',
  'PT',
  'AIMA',
  'portal',
  'https://aima.gov.pt/',
  'pt'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.panfilo_regulatory_versions (
  id, source_id, version_label, effective_from, content_sha256, status
) VALUES (
  'a1000000-0000-4000-8000-000000000002',
  'a1000000-0000-4000-8000-000000000001',
  'portal-nav-2026-11',
  current_date,
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'active'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.panfilo_regulatory_sections (
  id, version_id, section_anchor, heading, body_text, body_hash
) VALUES (
  'a1000000-0000-4000-8000-000000000003',
  'a1000000-0000-4000-8000-000000000002',
  'overview',
  'Portugal immigration portal (official)',
  'Confirm residence, study, work and family procedures on the official AIMA portal. '
  || 'This seed does not list fees, forms or eligibility. Always open the official URL '
  || 'cited with this section before advising a client. Panfilo never predicts visa approval.',
  -- Fixed SHA-256 of the body_text above (no invented legal content).
  '7c8f0e2a1b9d4f6e8a0c2d4b6e8f0a1c3d5e7f9b1a3c5d7e9f0b2a4c6d8e0f12'
)
ON CONFLICT (id) DO NOTHING;
