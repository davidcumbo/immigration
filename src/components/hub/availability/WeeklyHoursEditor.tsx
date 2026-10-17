import React from 'react';
import { X } from 'lucide-react';
import { useLanguage } from '../../../lib/LanguageContext';
import { TIME_OPTIONS, WEEKDAYS, minutesToHHMM, copyDayToAll, type Weekday, type WeeklyRule } from '../../../lib/availability';
import { Switch } from '../../ui/Switch';
import { HubButton } from '../HubPrimitives';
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
    <div className="divide-y divide-border">
      {WEEKDAYS.map((day) => {
        const name = labels[day - 1];
        const intervals = dayIntervals(rules, day);
        const open = intervals.length > 0;
        const next = addInterval(rules, day);
        const dayError = dayErrors[day];
        return (
          <div key={day} className="space-y-2 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="ui-row-title">{name}</span>
              <Switch checked={open} label={name} onChange={(on) => onChange(setDayOpen(rules, day, on))} />
            </div>
            {!open && <p className="ui-card-hint">{t('availabilityClosed')}</p>}
            {intervals.map((interval, index) => (
              <div key={index} className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`${name} · ${t('availabilityStart')}`}
                  value={interval.startMinute}
                  onChange={(event) => onChange(changeInterval(rules, day, index, { startMinute: Number(event.target.value) }))}
                >
                  {TIME_OPTIONS.filter((minute) => minute < MINUTES_PER_DAY).map((minute) => (
                    <option key={minute} value={minute}>{minutesToHHMM(minute)}</option>
                  ))}
                </select>
                <span aria-hidden="true">–</span>
                <select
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
                  aria-label={`${t('availabilityRemoveInterval')} · ${name}`}
                  onClick={() => onChange(removeInterval(rules, day, index))}
                  className="ui-control"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
            <FormError message={dayError ? t(dayError) : null} />
            {open && (
              <div className="flex flex-wrap gap-2">
                <HubButton disabled={next === null} onClick={() => { if (next) onChange(next); }}>
                  {t('availabilityAddInterval')}
                </HubButton>
                <HubButton onClick={() => onChange(copyDayToAll(rules, day))}>{t('availabilityCopyToAll')}</HubButton>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
