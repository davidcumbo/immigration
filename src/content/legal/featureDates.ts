/**
 * The platform's features, newest first, and the day each one reached members (ISO `YYYY-MM-DD`).
 *
 * This is the registry the /platform page is built from: its "What's new" list, and its date — the
 * page's "Last updated" line, its schema.org dateModified and the sitemap's <lastmod> — which is the
 * newest day here. Ship a feature that members should know about, add it here (and its words in every
 * language in features.ts, which the type checker requires), and the page and the sitemap follow.
 * A tiny module on purpose: the sitemap function reads it without bundling the pages' text.
 */

export const FEATURE_IDS = [
  'documentValidation',
  'relocationPanel',
  'videoMentoring',
  'servicesBooking',
  'buyForOrganizations',
  'groupsByCountry',
  'specialistSeal',
  'talentJobs',
] as const;

export type FeatureId = typeof FEATURE_IDS[number];

export const FEATURE_SINCE: Readonly<Record<FeatureId, string>> = Object.freeze({
  documentValidation: '2026-10-25',
  relocationPanel: '2026-10-22',
  videoMentoring: '2026-10-22',
  servicesBooking: '2026-10-17',
  buyForOrganizations: '2026-10-08',
  groupsByCountry: '2026-10-09',
  specialistSeal: '2026-10-06',
  talentJobs: '2026-10-05',
});

/** The newest day in the registry: when the /platform page last changed. */
export const FEATURES_UPDATED: string = Object.values(FEATURE_SINCE).reduce((newest, day) => (day > newest ? day : newest));
