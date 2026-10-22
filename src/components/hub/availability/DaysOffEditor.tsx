import React, { useState } from 'react';
import { useLanguage } from '../../../lib/LanguageContext';
import { validateTimeOff, type AvailabilityInput } from '../../../lib/availability';
import { UiField } from '../../ui/Surface';
import { HubButton } from '../HubPrimitives';
import { FormError } from '../FormError';
import { addTimeOff, removeTimeOff } from './availabilityDraft';

type TimeOffEntry = AvailabilityInput['timeOff'][number];

/** A day as the specialist reads it in the page's language: "24 dez. 2026". The dates are calendar days, so UTC keeps them. */
function formatDay(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${isoDate}T00:00:00Z`));
}

/**
 * The days the business is closed: a list of ranges, each removable, and a form for one more. The form
 * checks the range as it is typed (validateTimeOff), so "Adicionar" is only offered for a range that
 * the server would keep.
 */
export function DaysOffEditor({ timeOff, errors, today, locale, onChange }: {
  timeOff: readonly TimeOffEntry[];
  /** i18n key per range, from validateAvailabilityDraft; null when the range is fine. */
  errors: ReadonlyArray<string | null>;
  /** The business's local date: a range that already ended is history, not something to add. */
  today: string;
  locale: string;
  onChange: (timeOff: TimeOffEntry[]) => void;
}) {
  const { t } = useLanguage();
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState(today);
  const [note, setNote] = useState('');
  const range: TimeOffEntry = { startsOn, endsOn, note: note.trim() === '' ? null : note.trim() };
  const problem = validateTimeOff(range, today);

  return (
    <div className="space-y-3">
      {timeOff.length === 0 && <p className="ui-card-hint">{t('availabilityNoDaysOff')}</p>}
      <ul className="divide-y divide-border">
        {timeOff.map((entry, index) => {
          const error = errors[index];
          return (
            <li key={`${entry.startsOn}|${entry.endsOn}|${index}`} className="space-y-1 py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="ui-row-title block">{`${formatDay(entry.startsOn, locale)} – ${formatDay(entry.endsOn, locale)}`}</span>
                  {entry.note && <span className="ui-row-desc block">{entry.note}</span>}
                </span>
                <HubButton onClick={() => onChange(removeTimeOff(timeOff, index))}>{t('availabilityRemoveDaysOff')}</HubButton>
              </div>
              <FormError message={error ? t(error) : null} />
            </li>
          );
        })}
      </ul>
      <div className="grid gap-2 sm:grid-cols-2">
        <UiField label={t('availabilityFrom')}>
          <input type="date" min={today} value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
        </UiField>
        <UiField label={t('availabilityTo')}>
          <input type="date" min={startsOn || today} value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
        </UiField>
      </div>
      <UiField label={t('availabilityNote')}>
        <input maxLength={120} value={note} onChange={(event) => setNote(event.target.value)} />
      </UiField>
      <FormError message={problem ? t(problem) : null} />
      <HubButton
        disabled={problem !== null}
        onClick={() => {
          onChange(addTimeOff(timeOff, range));
          setStartsOn(today);
          setEndsOn(today);
          setNote('');
        }}
      >
        {t('availabilityAddDaysOff')}
      </HubButton>
    </div>
  );
}
