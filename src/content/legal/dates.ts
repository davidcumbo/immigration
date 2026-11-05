/**
 * When the text of each institutional page last changed (ISO `YYYY-MM-DD`). One place, and a tiny
 * module on purpose: besides the pages' own "Last updated" line and their schema.org dateModified,
 * the sitemap function (functions/sitemap.xml.ts) reads it for <lastmod>, and must not have to
 * bundle the pages' whole text to do so. Change a date together with the text it describes.
 */

import { FEATURES_UPDATED } from './featureDates';
import type { SiteSlug } from './types';

export const LEGAL_UPDATED = '2026-10-23';
export const ABOUT_UPDATED = '2026-10-23';
/**
 * The Terms moved alone on 2026-10-29 (the Modo Panfilo.ai paragraph) and again with the card
 * payments paragraphs (HandyPay). That text ships at go-live step 10a (docs/runbooks/handypay.md, section 3a), not with the first
 * slice: set this date to the day the deploy of that step goes out.
 */
export const TERMS_UPDATED = '2026-11-01';
/**
 * The Privacy page moved alone on 2026-11-05 (the account-deletion sentence under "Erasure") and moves again with the
 * card payments rows (HandyPay). It has its own date because LEGAL_UPDATED is shared with the accessibility page, which
 * did not change. Set it to the day of go-live step 10a, together with TERMS_UPDATED; until then it keeps the date of the
 * text that is already public.
 */
export const PRIVACY_UPDATED = '2026-11-05';
/**
 * The Cookies page moved with one sentence about the payment page of HandyPay and Stripe; the accessibility page,
 * which shares LEGAL_UPDATED, did not. Set it to the day of go-live step 10a, together with the two dates above.
 */
export const COOKIES_UPDATED = '2026-11-01';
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
  cookies: COOKIES_UPDATED,
  accessibility: LEGAL_UPDATED,
});
