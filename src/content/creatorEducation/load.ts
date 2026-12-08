import type { CreatorEducationGuide, CreatorEducationLang } from './types';

/**
 * Literal dynamic imports — one chunk per language. Never use a template
 * specifier here (Vite would merge every pack into one download).
 */
const LOADERS: Record<CreatorEducationLang, () => Promise<{ guide: CreatorEducationGuide }>> = {
  pt: () => import('./pt'),
  en: () => import('./en'),
  fr: () => import('./fr'),
  es: () => import('./es'),
  sw: () => import('./sw'),
};

export async function loadCreatorEducationGuide(
  lang: CreatorEducationLang,
): Promise<CreatorEducationGuide> {
  const mod = await LOADERS[lang]();
  return mod.guide;
}
