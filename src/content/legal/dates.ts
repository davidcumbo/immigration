/**
 * When the text of each institutional page last changed (ISO `YYYY-MM-DD`). One place, and a tiny
 * module on purpose: besides the pages' own "Last updated" line and their schema.org dateModified,
 * the sitemap function (functions/sitemap.xml.ts) reads it for <lastmod>, and must not have to
 * bundle the pages' whole text to do so. Change a date together with the text it describes.
 */

import { FEATURES_UPDATED } from './featureDates';
import type { SiteSlug } from './types';

export const LEGAL_UPDATED = '2026-10-23';
/**
 * The Privacy page moved alone on 2026-11-05 (the account-deletion sentence under "Erasure") and again
 * on 2026-11-06 (Panfilo.ai for business: its conversations, the talent facts it reads, and the
 * audience figures organizations get only as rounded totals of groups of 20 or more).
 */
export const PRIVACY_UPDATED = '2026-11-06';
export const ABOUT_UPDATED = '2026-10-23';
/** The Terms moved alone on 2026-10-29 (the Modo Panfilo.ai paragraph); the other three legal pages did not. */
export const TERMS_UPDATED = '2026-10-29';
/** The platform page's last editorial change; the page is dated by the newer of this and its feature registry. */
export const PLATFORM_TEXT_UPDATED = '2026-10-29';
/** The platform page follows its feature registry (featureDates.ts): a new feature moves it. */
export const PLATFORM_UPDATED = FEATURES_UPDATED > PLATFORM_TEXT_UPDATED ? FEATURES_UPDATED : PLATFORM_TEXT_UPDATED;
export const INVESTORS_UPDATED = '2026-10-25';

export const PAGE_UPDATED: Readonly<Record<SiteSlug, string>> = Object.freeze({
  about: ABOUT_UPDATED,
  platform: PLATFORM_UPDATED,
  investors: INVESTORS_UPDATED,
  terms: TERMS_UPDATED,
  privacy: PRIVACY_UPDATED,
  cookies: LEGAL_UPDATED,
  accessibility: LEGAL_UPDATED,
});
