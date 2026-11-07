import React from 'react';
import { Accessibility, Check } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { useTheme } from '../../lib/ThemeContext';
import { THEMES, type Theme } from '../../lib/themeModes';
import { UiCard } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Aparência: each look shown as a small page in its own colours, whatever the current
 * one (the owner, 2026-11-06: "deve ter um preview de cada modo"); tapping one chooses it. Four
 * looks: Escuro, Claro, Pink and Preto e branco (src/lib/themeModes.ts). The colours come from
 * settings.css (.appearance-preview--dark / --light / --pink / --mono), which a test keeps equal to
 * the theme blocks of src/index.css.
 */

/** The dictionary key naming each look (also the value Settings shows beside "Aparência"). */
export const THEME_LABEL_KEY: Readonly<Record<Theme, string>> = {
  dark: 'darkMode',
  light: 'lightMode',
  pink: 'pinkMode',
  mono: 'monoMode',
};

const MODES: ReadonlyArray<{ id: Theme; labelKey: string }> = THEMES.map((id) => ({ id, labelKey: THEME_LABEL_KEY[id] }));

/** A page in miniature: the bar, a post with its picture and text, a card, a blue button. */
function ModePreview({ mode }: { mode: Theme }) {
  return (
    <span className={`appearance-preview appearance-preview--${mode}`} aria-hidden="true">
      <span className="appearance-preview-bar">
        <span className="appearance-preview-dot" />
        <span className="appearance-preview-line" style={{ width: '42%' }} />
      </span>
      <span className="appearance-preview-card">
        <span className="appearance-preview-bar">
          <span className="appearance-preview-dot" />
          <span className="appearance-preview-line" style={{ width: '50%' }} />
        </span>
        <span className="appearance-preview-media" />
        <span className="appearance-preview-line appearance-preview-line--muted" style={{ width: '80%' }} />
      </span>
      <span className="appearance-preview-card">
        <span className="appearance-preview-line" style={{ width: '64%' }} />
        <span className="appearance-preview-line appearance-preview-line--muted" style={{ width: '90%' }} />
      </span>
      <span className="appearance-preview-pill" />
    </span>
  );
}

export function AppearanceSettings() {
  const { t } = useLanguage();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  return (
    <UiCard padded>
      <div className="appearance-options" role="radiogroup" aria-label={t('appearance')}>
        {MODES.map(({ id, labelKey }) => {
          const on = theme === id;
          return (
            <button key={id} type="button" role="radio" aria-checked={on} className="appearance-option" onClick={() => setTheme(id)}>
              <ModePreview mode={id} />
              <span className="appearance-option-label">
                {t(labelKey)}
                <span className="appearance-option-radio">{on && <Check size={13} strokeWidth={3} aria-hidden />}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="vision-note">{t('appearanceNote')}</p>
      <div className="appearance-a11y">
        <div className="appearance-a11y-text">
          <p className="appearance-a11y-title">{t('appearanceA11yTitle')}</p>
          <p className="appearance-a11y-desc">{t('appearanceA11yDesc')}</p>
        </div>
        <button type="button" className="settings-cta" onClick={() => navigate('/settings?section=accessibility')}>
          <Accessibility size={16} aria-hidden="true" />{t('appearanceA11yOpen')}
        </button>
      </div>
    </UiCard>
  );
}
