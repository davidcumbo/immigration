import React, { useState } from 'react';
import { ChevronRight, FileText, Mail } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { reduceMotionChosen, setReduceMotion, systemPrefersReducedMotion } from '../../lib/reduceMotion';
import { safeContactHref } from '../../lib/safeUrl';
import { CONTACT_ADDRESSES } from '../../content/legal/entity';
import { UiCard, UiRow } from '../ui/Surface';
import { Switch } from '../ui/Switch';
import './settings.css';

/**
 * Settings › Acessibilidade. The member's own "reduce motion" (src/lib/reduceMotion.ts), the
 * accessibility statement, and where to write about a barrier. Text size and contrast are the
 * device's: the platform follows the system's settings for both, so there is nothing to repeat here.
 */
export function AccessibilitySettings() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const system = systemPrefersReducedMotion();
  const [chosen, setChosen] = useState(reduceMotionChosen);

  return (
    <>
      <UiCard>
        <UiRow title={t('a11yReduceMotion')} desc={t(system ? 'a11yReduceMotionSystem' : 'a11yReduceMotionDesc')}>
          <span data-guide="a11y-reduce-motion" className="inline-flex">
          <Switch
            checked={chosen || system}
            disabled={system}
            label={t('a11yReduceMotion')}
            onChange={(next) => {
              setReduceMotion(next);
              setChosen(next);
            }}
          />
          </span>
        </UiRow>
      </UiCard>
      <UiCard className="mt-4">
        <button type="button" className="ui-list-row" onClick={() => navigate('/accessibility')}>
          <FileText className="ui-list-icon" aria-hidden />
          <span className="ui-list-main ui-list-title">{t('a11yStatement')}</span>
          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
        </button>
        <a className="ui-list-row" href={safeContactHref(`mailto:${CONTACT_ADDRESSES.accessibility}`)}>
          <Mail className="ui-list-icon" aria-hidden />
          <span className="ui-list-main">
            <span className="ui-list-title">{t('a11yContact')}</span>
            <span className="ui-list-desc">{CONTACT_ADDRESSES.accessibility}</span>
          </span>
          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
        </a>
      </UiCard>
    </>
  );
}
