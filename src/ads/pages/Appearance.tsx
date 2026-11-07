import { LooksPicker, VisionSettings, type LooksWords } from '../../looks/LooksSettings';
import { useCrumb } from '../AdsManagerShell';
import { useAdsT } from '../i18n';
import { useAdsTheme } from '../theme';
import { PageHeader } from '../ui';

/**
 * Aparência e acessibilidade (the owner, 2026-11-07): the account's look — Escuro, Claro, Pink or
 * Preto e branco, the same as immitrip.com and HIMMIH Business; choosing one here saves it to the
 * account — and Visão (text size, reading spacing, high contrast) and reduce motion, on this device.
 */
export function AppearancePage() {
  useCrumb(null);
  const { t } = useAdsT();
  const [theme, setTheme] = useAdsTheme();
  const words: LooksWords = {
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
  };
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t('looks.title')} description={t('looks.description')} />
      <LooksPicker theme={theme} onChoose={setTheme} words={words} />
      <VisionSettings words={words} />
    </div>
  );
}
