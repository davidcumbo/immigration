export type { GuideLang, GuideSection, PanfiloGuide } from './types';
export { loadPanfiloGuide } from './load';
export { SECTION_IDS as PANFILO_GUIDE_SECTION_IDS } from './shared';

import type { GuideLang, PanfiloGuide } from './types';
import { guide as pt } from './pt';
import { guide as en } from './en';
import { guide as fr } from './fr';
import { guide as es } from './es';
import { guide as sw } from './sw';

/** Eager aggregate for tests only — UI uses loadPanfiloGuide. */
export const PANFILO_GUIDE: Record<GuideLang, PanfiloGuide> = { pt, en, fr, es, sw };
