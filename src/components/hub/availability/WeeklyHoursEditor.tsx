import { X } from 'lucide-react';
import { useLanguage } from '../../../lib/LanguageContext';
import { TIME_OPTIONS, WEEKDAYS, minutesToHHMM, copyDayToAll, type Weekday, type WeeklyRule } from '../../../lib/availability';
import { Switch } from '../../ui/Switch';
import { FormError } from '../FormError';
import { addInterval, changeInterval, dayIntervals, removeInterval, setDayOpen } from './availabilityDraft';

const MINUTES_PER_DAY = 1440;

/**
 * The week, Monday first: a switch opens or closes each day, and an open day lists its intervals
 * with a start and an end every quarter hour. A day's own problem (an overlap, too many intervals)
 * is named under that day, so the specialist sees which day to fix.
 */
export function WeeklyHoursEditor({ rules, dayErrors, labels, onChange }: {
  rules: readonly WeeklyRule[];
  /** i18n key per day that has a problem, from validateWeeklyRules. */
  dayErrors: Partial<Record<Weekday, string>>;
  /** The seven weekday names, Monday first, in the viewer's language. */
  labels: readonly string[];
  onChange: (rules: WeeklyRule[]) => void;
}) {
  const { t } = useLanguage();
  return (
    <ul className="hubd-week">
      {WEEKDAYS.map((day) => {
        const name = labels[day - 1];
        const intervals = dayIntervals(rules, day);
        const open = intervals.length > 0;
        const next = addInterval(rules, day);
        const dayError = dayErrors[day];
        return (
          <li key={day} className="hubd-day-row">
            <div className="hubd-day-head">
              <span className="hubd-day-name">{name}</span>
              {!open && <span className="dash-chip hubd-day-closed">{t('availabilityClosed')}</span>}
              <span className="dash-switch">
                <Switch checked={open} label={name} onChange={(on) => onChange(setDayOpen(rules, day, on))} />
              </span>
            </div>
            {intervals.map((interval, index) => (
              <div key={index} className="hubd-interval">
                <select
                  className="dash-input"
                  aria-label={`${name} · ${t('availabilityStart')}`}
                  value={interval.startMinute}
                  onChange={(event) => onChange(changeInterval(rules, day, index, { startMinute: Number(event.target.value) }))}
                >
                  {TIME_OPTIONS.filter((minute) => minute < MINUTES_PER_DAY).map((minute) => (
                    <option key={minute} value={minute}>{minutesToHHMM(minute)}</option>
                  ))}
                </select>
                <span className="hubd-interval-dash" aria-hidden="true">–</span>
                <select
                  className="dash-input"
                  aria-label={`${name} · ${t('availabilityEnd')}`}
                  value={interval.endMinute}
                  onChange={(event) => onChange(changeInterval(rules, day, index, { endMinute: Number(event.target.value) }))}
                >
                  {TIME_OPTIONS.filter((minute) => minute > interval.startMinute || minute === interval.endMinute).map((minute) => (
                    <option key={minute} value={minute}>{minutesToHHMM(minute)}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="dash-icon-btn"
                  aria-label={`${t('availabilityRemoveInterval')} · ${name}`}
                  onClick={() => onChange(removeInterval(rules, day, index))}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            ))}
            <FormError message={dayError ? t(dayError) : null} />
            {open && (
              <div className="dash-actions">
                <button type="button" className="dash-btn" disabled={next === null} onClick={() => { if (next) onChange(next); }}>
                  {t('availabilityAddInterval')}
                </button>
                <button type="button" className="dash-btn" onClick={() => onChange(copyDayToAll(rules, day))}>
                  {t('availabilityCopyToAll')}
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
