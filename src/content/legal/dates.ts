/**
 * When the text of each institutional page last changed (ISO `YYYY-MM-DD`). One place, and a tiny
 * module on purpose: besides the pages' own "Last updated" line and their schema.org dateModified,
 * the sitemap function (functions/sitemap.xml.ts) reads it for <lastmod>, and must not have to
 * bundle the pages' whole text to do so. Change a date together with the text it describes.
 */

import { FEATURES_UPDATED } from './featureDates';
import type { SiteSlug } from './types';

/** 2026-11-07: the first-visit guide's progress (kept with the account, copied on the device). */
export const PRIVACY_UPDATED = '2026-11-07';
/** Cookies moved on 2026-11-07 with Privacy: the guide's copy on the device is listed. */
export const COOKIES_UPDATED = '2026-11-07';
/** About moved on 2026-11-06 (HIMMIH TRIP; Kiswahili joins the languages it is available in). */
export const ABOUT_UPDATED = '2026-11-06';
export const TERMS_UPDATED = '2026-11-06';
/** The platform page's last editorial change; the page is dated by the newer of this and its feature registry. */
export const PLATFORM_TEXT_UPDATED = '2026-11-06';
/** The platform page follows its feature registry (featureDates.ts): a new feature moves it. */
export const PLATFORM_UPDATED = FEATURES_UPDATED > PLATFORM_TEXT_UPDATED ? FEATURES_UPDATED : PLATFORM_TEXT_UPDATED;
export const INVESTORS_UPDATED = '2026-11-06';
/** Accessibility moved on 2026-11-06 (Kiswahili: the site's languages are five). */
export const ACCESSIBILITY_UPDATED = '2026-11-06';

export const PAGE_UPDATED: Readonly<Record<SiteSlug, string>> = Object.freeze({
  about: ABOUT_UPDATED,
  platform: PLATFORM_UPDATED,
  investors: INVESTORS_UPDATED,
  terms: TERMS_UPDATED,
  privacy: PRIVACY_UPDATED,
  cookies: COOKIES_UPDATED,
  accessibility: ACCESSIBILITY_UPDATED,
});
