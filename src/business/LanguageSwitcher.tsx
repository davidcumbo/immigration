import { Check, Globe } from 'lucide-react';
import { BUSINESS_LANGUAGES, BUSINESS_LANGUAGE_NAMES, useBusinessT, type BusinessLanguage } from './i18n';
import { usePopover } from './ui';

/** The four languages as menu rows, each named in itself. Choosing one stores an explicit choice. */
export function LanguageMenuItems({ onChoose }: { onChoose?: () => void }) {
  const { language, setLanguage, t } = useBusinessT();
  const choose = (next: BusinessLanguage) => {
    if (next !== language) setLanguage(next);
    onChoose?.();
  };
  return (
    <div role="group" aria-label={t('language.label')}>
      <p className="px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-biz-muted">{t('language.label')}</p>
      {BUSINESS_LANGUAGES.map((code) => (
        <button key={code} type="button" role="menuitemradio" aria-checked={code === language} lang={code}
          className="biz-menu-item" onClick={() => choose(code)}>
          <span className="min-w-0 flex-1">{BUSINESS_LANGUAGE_NAMES[code]}</span>
          {code === language && <Check className="h-4 w-4 text-biz-accent-text" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

export function LanguageSwitcher() {
  const { language, t } = useBusinessT();
  const menu = usePopover();
  return (
    <div className="relative" ref={menu.ref}>
      <button type="button" className="biz-icon-btn gap-1.5 sm:w-auto sm:px-2.5" aria-haspopup="menu" aria-expanded={menu.open}
        onClick={menu.toggle} aria-label={t('language.choose')}>
        <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden text-[13px] font-semibold sm:inline">{BUSINESS_LANGUAGE_NAMES[language]}</span>
      </button>
      {menu.open && (
        <div role="menu" className="biz-popover absolute right-0 top-11 z-40 w-52 p-1">
          <LanguageMenuItems onChoose={() => menu.setOpen(false)} />
        </div>
      )}
    </div>
  );
}
