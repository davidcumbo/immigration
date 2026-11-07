import { LooksPicker } from '../../looks/LooksSettings';
import { useCrumb } from '../AdsManagerShell';
import { useAdsT } from '../i18n';
import { looksWords } from '../looksWords';
import { useAdsTheme } from '../theme';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../ui';

/**
 * Aparência (the owner, 2026-11-07): the account's look — Escuro, Claro, Pink or Preto e branco, the
 * same as immitrip.com and HIMMIH Business. Choosing one here saves it to the account. Text size,
 * contrast and motion have their own page, Acessibilidade (pages/Accessibility.tsx).
 */
export function AppearancePage() {
  useCrumb(null);
  const { t } = useAdsT();
  const [theme, setTheme] = useAdsTheme();
  const navigate = useNavigate();
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t('looks.title')} description={t('looks.description')} />
      <LooksPicker theme={theme} onChoose={setTheme} words={looksWords(t)} onOpenAccessibility={() => navigate('/accessibility')} />
    </div>
  );
}
