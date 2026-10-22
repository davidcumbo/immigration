import React from 'react';
import { useLanguage } from '../../../lib/LanguageContext';
import type { BookingRules } from '../../../lib/availability';
import { formatSession } from '../../../lib/serviceCatalog';
import { UiField } from '../../ui/Surface';
import { FormError } from '../FormError';
import { BUFFER_PRESETS, NOTICE_PRESETS, SLOT_STEP_OPTIONS, optionsIncluding } from './availabilityDraft';

/**
 * The four rules every booking is checked against. Each choice is a preset, and a saved value that is
 * not one of them joins the list, so the editor shows what is stored instead of a blank select.
 */
export function BookingRulesEditor({ settings, maxAdvanceError, locale, onChange }: {
  settings: BookingRules;
  /** The message for "Marcar até" outside 1 to 365 days, or null. */
  maxAdvanceError: string | null;
  locale: string;
  onChange: (settings: BookingRules) => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="space-y-3">
      <UiField label={t('availabilityMinNotice')}>
        <select
          value={settings.minNoticeMinutes}
          onChange={(event) => onChange({ ...settings, minNoticeMinutes: Number(event.target.value) })}
        >
          {optionsIncluding(NOTICE_PRESETS, settings.minNoticeMinutes).map((minutes) => (
            <option key={minutes} value={minutes}>{minutes === 0 ? t('availabilityNoNotice') : formatSession(minutes, locale)}</option>
          ))}
        </select>
      </UiField>
      <UiField label={t('availabilityMaxAdvance')}>
        <div className="flex items-center gap-2">
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={365}
            step={1}
            aria-invalid={maxAdvanceError ? true : undefined}
            value={settings.maxAdvanceDays}
            onChange={(event) => onChange({ ...settings, maxAdvanceDays: Number(event.target.value) })}
          />
          <span className="text-sm font-semibold text-muted-foreground">{t('availabilityDays')}</span>
        </div>
      </UiField>
      <FormError message={maxAdvanceError ? t(maxAdvanceError) : null} />
      <UiField label={t('availabilityBuffer')}>
        <select
          value={settings.bufferMinutes}
          onChange={(event) => onChange({ ...settings, bufferMinutes: Number(event.target.value) })}
        >
          {optionsIncluding(BUFFER_PRESETS, settings.bufferMinutes).map((minutes) => (
            <option key={minutes} value={minutes}>{minutes === 0 ? t('availabilityNoBuffer') : formatSession(minutes, locale)}</option>
          ))}
        </select>
      </UiField>
      <UiField label={t('availabilitySlotStep')}>
        <select
          value={settings.slotStepMinutes}
          onChange={(event) => {
            const step = SLOT_STEP_OPTIONS.find((option) => String(option) === event.target.value);
            if (step) onChange({ ...settings, slotStepMinutes: step });
          }}
        >
          {SLOT_STEP_OPTIONS.map((step) => <option key={step} value={step}>{`${step} min`}</option>)}
        </select>
      </UiField>
    </div>
  );
}
