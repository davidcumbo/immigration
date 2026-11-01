import { useState } from 'react';
import { useLanguage } from '../../../lib/LanguageContext';
import { validateTimeOff, type AvailabilityInput } from '../../../lib/availability';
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
    <>
      {timeOff.length === 0 ? <p className="dash-empty">{t('availabilityNoDaysOff')}</p> : (
        <ul className="dash-rows">
          {timeOff.map((entry, index) => {
            const error = errors[index];
            return (
              <li key={`${entry.startsOn}|${entry.endsOn}|${index}`} className="dash-row dash-row--wrap">
                <span className="dash-row-main">
                  <span className="dash-row-title dash-row-title--wrap">{`${formatDay(entry.startsOn, locale)} – ${formatDay(entry.endsOn, locale)}`}</span>
                  {entry.note && <span className="dash-row-desc hubd-wrap">{entry.note}</span>}
                  <FormError message={error ? t(error) : null} />
                </span>
                <button type="button" className="dash-btn" onClick={() => onChange(removeTimeOff(timeOff, index))}>
                  {t('availabilityRemoveDaysOff')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="hubd-range-form">
        <div className="hubd-range-dates">
          <label className="dash-field">
            <span className="dash-field-label">{t('availabilityFrom')}</span>
            <input className="dash-input" type="date" min={today} value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
          </label>
          <label className="dash-field">
            <span className="dash-field-label">{t('availabilityTo')}</span>
            <input className="dash-input" type="date" min={startsOn || today} value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
          </label>
        </div>
        <label className="dash-field">
          <span className="dash-field-label">{t('availabilityNote')}</span>
          <input className="dash-input" maxLength={120} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <FormError message={problem ? t(problem) : null} />
        <div className="dash-actions">
          <button
            type="button"
            className="dash-btn"
            disabled={problem !== null}
            onClick={() => {
              onChange(addTimeOff(timeOff, range));
              setStartsOn(today);
              setEndsOn(today);
              setNote('');
            }}
          >
            {t('availabilityAddDaysOff')}
          </button>
        </div>
      </div>
    </>
  );
}
