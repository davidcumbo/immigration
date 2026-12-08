import React from 'react';
import { LANGUAGE_REGISTRY, type LanguageAvailability } from '../lib/i18n/languageRegistry';
import { useLanguage } from '../lib/LanguageContext';
import { DashCard } from '../dashboard/DashKit';

/**
 * Staff view of the central language registry (availability is edited in
 * `languageRegistry.ts` and shipped with the console/Pages tip — that file is
 * the admin-central control for which locales are selectable).
 */
const TONE: Record<LanguageAvailability, string> = {
  available: 'dash-delta--up',
  in_progress: 'dash-delta--flat',
  planned: 'dash-delta--flat',
};

export function AdminLanguagesPanel({ index = 0 }: { index?: number }) {
  const { t } = useLanguage();
  const available = LANGUAGE_REGISTRY.filter((e) => e.availability === 'available').length;
  const planned = LANGUAGE_REGISTRY.length - available;

  return (
    <DashCard
      span={12}
      index={index}
      title={t('adminLanguagesTitle') || 'Interface languages'}
      description={
        t('adminLanguagesDesc')
        || 'Central registry: only “available” locales are selectable. Planned languages wait for human-reviewed dictionaries.'
      }
    >
      <p className="dash-figure dash-figure--sm mb-3">
        {available} {t('adminLanguagesAvailable') || 'available'}
        {' · '}
        {planned} {t('adminLanguagesPlanned') || 'planned'}
      </p>
      <ul className="dash-rows">
        {LANGUAGE_REGISTRY.map((entry) => (
          <li key={entry.id} className="dash-row">
            <span className="dash-row-title">
              {entry.nativeName}
              <span className="dash-card-desc"> · {entry.englishName} ({entry.id})</span>
            </span>
            <span className={`dash-delta ${TONE[entry.availability]}`}>
              {entry.availability}
              {entry.direction === 'rtl' ? ' · rtl' : ''}
            </span>
          </li>
        ))}
      </ul>
    </DashCard>
  );
}
