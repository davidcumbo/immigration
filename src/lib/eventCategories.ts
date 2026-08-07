// Fixed category list for events.category (matches the DB CHECK constraint in
// supabase/migrations/20260807130000_events_module.sql). Each key has a
// matching t('eventCategory_<key>') translation.
export const EVENT_CATEGORIES = [
  'networking',
  'newcomer_integration',
  'workshop',
  'training',
  'career',
  'immigration_docs',
  'housing',
  'family',
  'community_coffee',
  'community_dinner',
  'cultural_party',
  'culture_tradition',
  'sports',
  'hiking',
  'excursion',
  'tourism',
  'volunteering',
  'music',
  'conference',
  'entrepreneurship',
  'women',
  'men',
  'kids_family',
  'general_meetup',
  'other',
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];
