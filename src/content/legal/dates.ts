/**
 * When the text of each institutional page last changed (ISO `YYYY-MM-DD`). One place, and a tiny
 * module on purpose: besides the pages' own "Last updated" line and their schema.org dateModified,
 * the sitemap function (functions/sitemap.xml.ts) reads it for <lastmod>, and must not have to
 * bundle the pages' whole text to do so. Change a date together with the text it describes.
 */

import type { SiteSlug } from './types';

export const LEGAL_UPDATED = '2026-10-23';
export const ABOUT_UPDATED = '2026-10-23';

export const PAGE_UPDATED: Readonly<Record<SiteSlug, string>> = Object.freeze({
  about: ABOUT_UPDATED,
  terms: LEGAL_UPDATED,
  privacy: LEGAL_UPDATED,
  cookies: LEGAL_UPDATED,
  accessibility: LEGAL_UPDATED,
});
