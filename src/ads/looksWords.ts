import type { LooksWords } from '../looks/LooksSettings';

/** The words of the shared Aparência and Acessibilidade pages (src/looks), from this product's dictionary. */
export function looksWords(t: (key: string) => string): LooksWords {
  return {
    appearance: t('looks.appearance'),
    looks: { dark: t('looks.dark'), light: t('looks.light'), pink: t('looks.pink'), mono: t('looks.mono') },
    appearanceNote: t('looks.note'),
    vision: t('looks.vision'),
    textSize: t('looks.textSize'),
    textSizeDesc: t('looks.textSizeDesc'),
    textSizeSample: t('looks.textSizeSample'),
    readingSpacing: t('looks.readingSpacing'),
    readingSpacingDesc: t('looks.readingSpacingDesc'),
    highContrast: t('looks.highContrast'),
    highContrastDesc: t('looks.highContrastDesc'),
    highContrastSystem: t('looks.highContrastSystem'),
    deviceNote: t('looks.deviceNote'),
    motion: t('looks.motion'),
    reduceMotion: t('looks.reduceMotion'),
    reduceMotionDesc: t('looks.reduceMotionDesc'),
    reduceMotionSystem: t('looks.reduceMotionSystem'),
    a11yTitle: t('looks.a11yTitle'),
    a11yDesc: t('looks.a11yDesc'),
    a11yOpen: t('looks.a11yOpen'),
    presetTitle: t('looks.presetTitle'),
    presetDesc: t('looks.presetDesc'),
    presetChanged: t('looks.presetChanged'),
    presetReset: t('looks.presetReset'),
  };
}
