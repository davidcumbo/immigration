/**
 * The practical guides (src/data/countryGuides.ts) are written once, in Portuguese; a reader of another
 * language gets each text from that language's dictionary (src/data/countryGuideWords/<lang>.ts), keyed
 * by the Portuguese text. One small file per language, loaded only when a guide is shown in it.
 */
import type { GeoLanguage } from './geo/types';

export type GuideWords = Readonly<Record<string, string>>;

const LOADERS: Readonly<Record<Exclude<GeoLanguage, 'pt'>, () => Promise<{ default: GuideWords }>>> = {
  en: () => import('../data/countryGuideWords/en'),
  fr: () => import('../data/countryGuideWords/fr'),
  es: () => import('../data/countryGuideWords/es'),
  sw: () => import('../data/countryGuideWords/sw'),
};

/** The dictionary for a language; an empty one for Portuguese (the guides' own language). */
export async function loadGuideWords(language: GeoLanguage): Promise<GuideWords> {
  if (language === 'pt') return {};
  return (await LOADERS[language]()).default;
}

/** A guide text in the reader's language: its translation, else the text as written. */
export function guideWord(words: GuideWords | null, raw: string): string {
  return (words && words[raw]) || raw;
}
