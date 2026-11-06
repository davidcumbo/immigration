import React from 'react';
import { Check } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useTheme, type Theme } from '../../lib/ThemeContext';
import { UiCard } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Aparência: each mode shown as a small page in its own colours, whatever the current
 * theme (the owner, 2026-11-06: "deve ter um preview de cada modo"); tapping one chooses it. The
 * colours come from settings.css (.appearance-preview--dark / --light), which a test keeps equal to
 * the theme blocks of src/index.css.
 */

const MODES: ReadonlyArray<{ id: Theme; labelKey: string }> = [
  { id: 'dark', labelKey: 'darkMode' },
  { id: 'light', labelKey: 'lightMode' },
];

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
    </UiCard>
  );
}
