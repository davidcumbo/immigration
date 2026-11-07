import { VisionSettings } from '../../looks/LooksSettings';
import { useCrumb } from '../AdsManagerShell';
import { useAdsT } from '../i18n';
import { looksWords } from '../looksWords';
import { PageHeader } from '../ui';

/**
 * Acessibilidade (the owner, 2026-11-07: "Acessibilidade deve ficar mesmo na página acessibilidade"):
 * Visão — text size, reading spacing, high contrast — and reduce motion, on this device. The same
 * controls immitrip.com has in Settings › Acessibilidade.
 */
export function AccessibilityPage() {
  useCrumb(null);
  const { t } = useAdsT();
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t('looks.accessibilityTitle')} description={t('looks.accessibilityDescription')} />
      <VisionSettings words={looksWords(t)} />
    </div>
  );
}
