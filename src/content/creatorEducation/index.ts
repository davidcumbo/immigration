export type {
  CreatorEducationGuide,
  CreatorEducationLang,
  CreatorEducationSection,
} from './types';
export { SECTION_IDS as CREATOR_EDUCATION_SECTION_IDS } from './shared';
export { loadCreatorEducationGuide } from './load';

import type { CreatorEducationGuide, CreatorEducationLang } from './types';
import { guide as pt } from './pt';
import { guide as en } from './en';
import { guide as fr } from './fr';
import { guide as es } from './es';
import { guide as sw } from './sw';

/** All packs — for tests and static prerender only. Prefer loadCreatorEducationGuide in UI. */
export const CREATOR_EDUCATION: Record<CreatorEducationLang, CreatorEducationGuide> = {
  pt,
  en,
  fr,
  es,
  sw,
};
