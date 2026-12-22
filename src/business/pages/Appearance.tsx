import { LooksPicker } from '../../looks/LooksSettings';
import { useBusinessT } from '../i18n';
import { looksWords } from '../looksWords';
import { useBusinessTheme } from '../theme';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../ui';
import { CookieAnalyticsSettings } from '../../analytics/CookieAnalyticsSettings';

/**
 * Aparência (the owner, 2026-11-07): the account's look — Escuro, Claro, Pink or Preto e branco, the
 * same as immitrip.com and HIMMIH Ads. Choosing one here saves it to the account. Text size, contrast
 * and motion have their own page, Acessibilidade (pages/Accessibility.tsx).
 */
export function Appearance() {
  const { t } = useBusinessT();
  const [theme, setTheme] = useBusinessTheme();
  const navigate = useNavigate();
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t('looks.title')} description={t('looks.description')} />
      <LooksPicker theme={theme} onChoose={setTheme} words={looksWords(t)} onOpenAccessibility={() => navigate('/accessibility')} />
      <CookieAnalyticsSettings />
    </div>
  );
}
