import { Check, Globe } from 'lucide-react';
import { ADS_LANGUAGES, ADS_LANGUAGE_NAMES, useAdsT, type AdsLanguage } from './i18n';
import { usePopover } from './ui';

/**
 * The four languages as menu rows. Each is named in itself ("Português", "Français"), so a reader
 * who cannot read the current interface can still find their own.
 *
 * Used inside the account menu (already a popover) and inside LanguageSwitcher below, so the list
 * is written once. Choosing a row stores it as an EXPLICIT choice, which from then on wins over a
 * language carried in from HIMMIH — see i18n/language.ts.
 */
export function LanguageMenuItems({ onChoose }: { onChoose?: () => void }) {
  const { language, setLanguage, t } = useAdsT();
  const choose = (next: AdsLanguage) => {
    if (next !== language) setLanguage(next);
    onChoose?.();
  };
  return (
    <div role="group" aria-label={t('language.label')}>
      <p className="px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-ads-muted">{t('language.label')}</p>
      {ADS_LANGUAGES.map((code) => (
        <button key={code} type="button" role="menuitemradio" aria-checked={code === language} lang={code}
          className="ads-menu-item" onClick={() => choose(code)}>
          <span className="min-w-0 flex-1">{ADS_LANGUAGE_NAMES[code]}</span>
          {code === language && <Check className="h-4 w-4 text-ads-accent-text" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

/**
 * Signed-out top bar: the same control HIMMIH shows on its own sign-in page — a globe and the
 * current language's name — so it is recognisable as the language picker. The name collapses to
 * the globe alone on a narrow phone, where the bar also has to hold the appearance toggle and
 * Sign in.
 */
export function LanguageSwitcher() {
  const { language, t } = useAdsT();
  const menu = usePopover();
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="ads-icon-btn gap-1.5 sm:w-auto sm:px-2.5" aria-haspopup="menu" aria-expanded={menu.open}
        onClick={menu.toggle} aria-label={t('language.choose')}>
        <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden text-[13px] font-semibold sm:inline">{ADS_LANGUAGE_NAMES[language]}</span>
      </button>
      {menu.open && (
        <div role="menu" className="ads-popover absolute right-0 top-11 z-40 w-52 p-1">
          <LanguageMenuItems onChoose={() => menu.setOpen(false)} />
        </div>
      )}
    </div>
  );
}
