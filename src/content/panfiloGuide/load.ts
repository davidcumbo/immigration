import type { GuideLang, PanfiloGuide } from './types';

const LOADERS: Record<GuideLang, () => Promise<{ guide: PanfiloGuide }>> = {
  pt: () => import('./pt'),
  en: () => import('./en'),
  fr: () => import('./fr'),
  es: () => import('./es'),
  sw: () => import('./sw'),
};

export async function loadPanfiloGuide(lang: GuideLang): Promise<PanfiloGuide> {
  const mod = await LOADERS[lang]();
  return mod.guide;
}
