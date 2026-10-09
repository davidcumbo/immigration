/**
 * The interests a profile can name — travelling and migrating only (owner, 2026-10-09: "apenas
 * interesses relacionados às viagens e emigração turismo e coisas relacionadas").
 *
 * Each value is an i18n key, stored as it is in profiles.interests and rendered with t(key). The
 * recommendation engine reads them through recommendation_settings.profile_interest_map, which
 * gives every key here topics of the content graph and one of the intents the graph already has
 * (20261009250000_rec_profile_signals.sql): Visas → understand_visa, Documents → prepare_documents,
 * Housing → find_accommodation, Integration → integrate_locally, and so on.
 *
 * Retired keys — Investment and Entrepreneurship (merged into Business), Technology and Other — were
 * rewritten in every profile by 20261009240000. Their labels stay in the locales, and their map
 * entries in the engine, for a page still open from before.
 */
export const PROFILE_INTEREST_KEYS = [
  'interestImmigration',
  'interestVisas',
  'interestDocuments',
  'interestEmployment',
  'interestStudy',
  'interestTourism',
  'interestAccommodation',
  'interestFamily',
  'interestBusiness',
  'interestIntegration',
] as const;

export type ProfileInterestKey = typeof PROFILE_INTEREST_KEYS[number];
