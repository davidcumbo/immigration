/**
 * "Why am I seeing this?" — reason code rendering (§27).
 *
 * The server returns a CODE, never prose. This module is the only place that turns one
 * into text, which is what makes the guarantee enforceable: a closed set of codes mapped
 * to a closed set of translated strings cannot leak an internal score, a private
 * relationship, or another user's name, in the way generated explanation text could.
 *
 * A NOTE ON t(). LanguageContext's `t(key)` returns '' for an unknown key rather than the
 * key itself, so a translation that was never added renders as an invisible blank rather
 * than as something obviously wrong. `recommendationReasonText` therefore treats an empty
 * result as "no explanation available" and returns null, and callers render nothing. The
 * keys below exist in all four locale files, which src/lib/i18n/locales.test.ts asserts.
 */

import type { RecReasonCode } from './types';

/** Reason code -> i18n key. */
const REASON_KEYS: Record<RecReasonCode, string> = {
  social: 'recReasonSocial',
  followed: 'recReasonFollowed',
  shared_community: 'recReasonSharedCommunity',
  mutual_companions: 'recReasonMutualCompanions',
  diaspora_here: 'recReasonDiasporaHere',
  diaspora_there: 'recReasonDiasporaThere',
  same_destination: 'recReasonSameDestination',
  same_city: 'recReasonSameCity',
  in_destination: 'recReasonInDestination',
  same_origin: 'recReasonSameOrigin',
  country_and_topic: 'recReasonCountryAndTopic',
  country: 'recReasonCountry',
  topic: 'recReasonTopic',
  discovery: 'recReasonDiscovery',
  popular: 'recReasonPopular',
  article_recommended: 'recReasonArticleRecommended',
  own: 'recReasonOwn',
  recent: 'recReasonRecent',
};

/**
 * Human-readable explanation for one recommendation, or null when there is nothing
 * worth saying.
 *
 * 'own' (the viewer's own story) and 'recent' (the non-personalized fallback ordering)
 * deliberately render nothing: neither is an explanation anyone needs, and labelling
 * every item with a badge turns a helpful signal into noise.
 */
export function recommendationReasonText(
  reason: RecReasonCode | undefined,
  t: (key: string) => string
): string | null {
  if (!reason) return null;
  if (reason === 'own' || reason === 'recent') return null;
  const key = REASON_KEYS[reason];
  if (!key) return null;
  const text = t(key);
  return text && text.trim() !== '' ? text : null;
}

/** Whether a reason is worth surfacing as a visible badge at all. */
export function hasVisibleReason(reason: RecReasonCode | undefined): boolean {
  return Boolean(reason) && reason !== 'own' && reason !== 'recent';
}

/** All reason i18n keys, so the locale test can assert they exist in every language. */
export const RECOMMENDATION_REASON_KEYS = Object.freeze(Object.values(REASON_KEYS));

/** Short social-proof line under the tile avatar stack ("3 companheiros em comum"). */
const PROOF_KEYS: Partial<Record<RecReasonCode, string>> = {
  mutual_companions: 'recProofMutual',
  shared_community: 'recProofSameGroup',
  same_city: 'recProofSameCity',
  diaspora_here: 'recProofSameCity',
  same_origin: 'recProofSameOrigin',
  diaspora_there: 'recProofSameRegion',
  same_destination: 'recProofSameDestination',
  in_destination: 'recProofSameDestination',
  topic: 'recProofSameInterests',
  country_and_topic: 'recProofSameInterests',
  social: 'recProofMutual',
};

export const RECOMMENDATION_PROOF_KEYS = Object.freeze(
  Array.from(new Set(Object.values(PROOF_KEYS))),
);

/** Compact "N companions …" label, or null when there is nothing to prove. */
export function recommendationProofText(
  reason: RecReasonCode | undefined,
  count: number,
  t: (key: string) => string,
): string | null {
  if (!reason || count < 1) return null;
  const key = PROOF_KEYS[reason] || 'recProofMutual';
  const template = t(key);
  if (!template || template.trim() === '') return null;
  return template.replace(/\{count\}/g, String(count));
}
