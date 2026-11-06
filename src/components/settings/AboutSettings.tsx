import React from 'react';
import { ChevronRight, Code2, Info, ShieldCheck, Smartphone } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { nativeBridge } from '../../lib/nativeBridge';
import { APP_BUILD_VERSION } from '../../lib/queryClient';
import { UiCard } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Sobre: the account's own page, what runs here (the app's version and the build), the
 * open-source libraries, and the platform's About page. The legal pages keep their own group on
 * the settings list (settingsLegalLinks.test.ts); this screen never repeats them.
 */

/** "1.2.0 · a1b2c3d4" in the app, the build alone on the site. */
export function versionLabel(): string {
  const build = String(APP_BUILD_VERSION).slice(0, 12);
  const bridge = nativeBridge();
  return bridge ? `${bridge.appVersion} · ${build}` : build;
}

export function AboutSettings() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const rows: Array<{ icon: typeof Info; label: string; desc?: string; value?: string; go?: () => void }> = [
    { icon: ShieldCheck, label: t('aboutYourAccount'), desc: t('helpAccountStatusDesc'), go: () => navigate('/settings?section=status') },
    { icon: Smartphone, label: t('aboutVersion'), value: versionLabel() },
    { icon: Code2, label: t('aboutLicenses'), desc: t('aboutLicensesDesc'), go: () => navigate('/settings?section=licenses') },
    { icon: Info, label: t('aboutHimmih'), go: () => navigate('/about') },
  ];
  return (
    <UiCard>
      {rows.map(({ icon: IconComponent, label, desc, value, go }) => (
        go ? (
          <button key={label} type="button" className="ui-list-row" onClick={go}>
            <IconComponent className="ui-list-icon" aria-hidden />
            <span className="ui-list-main">
              <span className="ui-list-title">{label}</span>
              {desc && <span className="ui-list-desc">{desc}</span>}
            </span>
            <ChevronRight className="ui-list-chevron" aria-hidden="true" />
          </button>
        ) : (
          <div key={label} className="ui-list-row">
            <IconComponent className="ui-list-icon" aria-hidden />
            <span className="ui-list-main ui-list-title">{label}</span>
            <span className="ui-list-value ui-list-value--quiet">{value}</span>
          </div>
        )
      ))}
    </UiCard>
  );
}
