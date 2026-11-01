import { useLanguage } from '../../../lib/LanguageContext';
import type { BookingRules } from '../../../lib/availability';
import { formatSession } from '../../../lib/serviceCatalog';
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
    <div className="hubd-rules">
      <label className="dash-field">
        <span className="dash-field-label">{t('availabilityMinNotice')}</span>
        <select
          className="dash-input"
          value={settings.minNoticeMinutes}
          onChange={(event) => onChange({ ...settings, minNoticeMinutes: Number(event.target.value) })}
        >
          {optionsIncluding(NOTICE_PRESETS, settings.minNoticeMinutes).map((minutes) => (
            <option key={minutes} value={minutes}>{minutes === 0 ? t('availabilityNoNotice') : formatSession(minutes, locale)}</option>
          ))}
        </select>
      </label>
      <div className="hubd-rule">
        <label className="dash-field">
          <span className="dash-field-label">{t('availabilityMaxAdvance')}</span>
          <span className="hubd-unit">
            <input
              className="dash-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={365}
              step={1}
              aria-invalid={maxAdvanceError ? true : undefined}
              value={settings.maxAdvanceDays}
              onChange={(event) => onChange({ ...settings, maxAdvanceDays: Number(event.target.value) })}
            />
            <span>{t('availabilityDays')}</span>
          </span>
        </label>
        <FormError message={maxAdvanceError ? t(maxAdvanceError) : null} />
      </div>
      <label className="dash-field">
        <span className="dash-field-label">{t('availabilityBuffer')}</span>
        <select
          className="dash-input"
          value={settings.bufferMinutes}
          onChange={(event) => onChange({ ...settings, bufferMinutes: Number(event.target.value) })}
        >
          {optionsIncluding(BUFFER_PRESETS, settings.bufferMinutes).map((minutes) => (
            <option key={minutes} value={minutes}>{minutes === 0 ? t('availabilityNoBuffer') : formatSession(minutes, locale)}</option>
          ))}
        </select>
      </label>
      <label className="dash-field">
        <span className="dash-field-label">{t('availabilitySlotStep')}</span>
        <select
          className="dash-input"
          value={settings.slotStepMinutes}
          onChange={(event) => {
            const step = SLOT_STEP_OPTIONS.find((option) => String(option) === event.target.value);
            if (step) onChange({ ...settings, slotStepMinutes: step });
          }}
        >
          {SLOT_STEP_OPTIONS.map((step) => <option key={step} value={step}>{`${step} min`}</option>)}
        </select>
      </label>
    </div>
  );
}
