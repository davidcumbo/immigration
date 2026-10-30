import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { fillCopy, formatLocalDay, formatSlotTime, sameOffsetAt } from '../../lib/bookingTime';
import { cn } from '../../lib/utils';
import type { EmptyWeekNotice, SlotWeek } from './slotWeek';
import { StepTitle } from './StepTitle';

/**
 * The day and time choice. Days and times are read in the viewer's zone; the specialist's clock is
 * added wherever it reads differently. The strip only ever says what the server offered: the model
 * (slotWeek.ts) has already dropped refused instants and placed the rest on the viewer's days.
 *
 * One instant for a booking (choosing another replaces it); up to `max` for a Panfilo.ai quote,
 * where the specialist offers the member a few of their own free times. Either way the parent owns
 * the choice: `onSelect` hands it the instant tapped, and `selected` is what it holds.
 */
export interface SlotPickerProps {
  titleRef: React.RefObject<HTMLHeadingElement | null>;
  /** The step's heading; the booking step's by default. */
  title?: string;
  week: SlotWeek;
  /** The first instant of the local week, so the strip can name its dates. */
  weekFromIso: string;
  day: string | null;
  onDay: (day: string) => void;
  selected: readonly string[];
  onSelect: (instant: string) => void;
  /** How many instants may be held at once. One by default; above one, a full choice disables the rest. */
  max?: number;
  /** The time pills at a finger's size (44 px on a touch screen), where choosing them is the only way on. */
  touch?: boolean;
  viewerZone: string;
  /** The business's zone, once the answer names it. */
  businessZone: string | null;
  locale: string;
  now: number;
  canGoBack: boolean;
  canGoForward: boolean;
  onWeek: (direction: -1 | 1) => void;
  /** What an empty week says: the week ahead, the date the horizon reaches, or why nothing can be booked. */
  emptyNotice: EmptyWeekNotice | null;
  /** The last day anyone can book, in words, for the 'untilHorizon' notice. */
  horizonText: string | null;
  /** Writes to the specialist, offered when nothing can be booked until the horizon. */
  onMessage?: () => void;
  busy: boolean;
  /**
   * Why the week could not be read, when it could not. The strip and the week arrows stay, so the
   * viewer can move to another week or ask again.
   */
  failure: string | null;
  onRetry: () => void;
}

const DAY_NAME = { weekday: 'long', day: 'numeric', month: 'long' } as const;

export function SlotPicker(props: SlotPickerProps) {
  const { t } = useLanguage();
  const { week, locale, viewerZone, businessZone } = props;
  const differs = (instant: string) => businessZone !== null && !sameOffsetAt(instant, viewerZone, businessZone);
  // Membership by epoch: the server may spell one instant with another offset than the choice holds.
  const chosen = (instant: string) => props.selected.some((picked) => Date.parse(picked) === Date.parse(instant));
  const max = props.max ?? 1;
  const full = max > 1 && props.selected.length >= max;
  const selectedDay = week.days.find((entry) => entry.day === props.day) ?? null;
  const first = week.days[0]?.day ?? '';
  const last = week.days[week.days.length - 1]?.day ?? '';
  const weekLabel = `${formatLocalDay(first, locale, { day: 'numeric', month: 'short' })} – ${formatLocalDay(last, locale, { day: 'numeric', month: 'short' })}`;

  return (
    <section>
      <StepTitle titleRef={props.titleRef}>{props.title ?? t('bookingStepSlot')}</StepTitle>

      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => props.onWeek(-1)}
          disabled={!props.canGoBack || props.busy}
          aria-label={t('bookingPreviousWeek')}
          className="ui-control ui-control--liquid disabled:opacity-40"
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <p className="text-sm font-semibold" aria-live="polite">{weekLabel}</p>
        <button
          type="button"
          onClick={() => props.onWeek(1)}
          disabled={!props.canGoForward || props.busy}
          aria-label={t('bookingNextWeek')}
          className="ui-control ui-control--liquid disabled:opacity-40"
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>

      <div role="group" aria-label={weekLabel} className="grid grid-cols-7 gap-1">
        {week.days.map((entry) => {
          const count = entry.slots.length;
          const offered = !entry.past && count > 0;
          const countText = count === 0
            ? t('bookingNoSlotsDay')
            : fillCopy(t(count === 1 ? 'bookingSlotCountOne' : 'bookingSlotCountMany'), { count: String(count) });
          return (
            <button
              key={entry.day}
              type="button"
              aria-pressed={entry.day === props.day}
              aria-disabled={!offered}
              aria-label={`${formatLocalDay(entry.day, locale, DAY_NAME)}, ${countText}`}
              onClick={offered ? () => props.onDay(entry.day) : undefined}
              className={cn(
                'flex flex-col items-center rounded-sm border border-border py-2 text-xs transition-colors',
                offered ? 'hover:border-accent' : 'opacity-40',
                entry.day === props.day && 'border-accent',
              )}
            >
              <span>{formatLocalDay(entry.day, locale, { weekday: 'short' })}</span>
              <span className="text-sm font-semibold">{formatLocalDay(entry.day, locale, { day: 'numeric' })}</span>
            </button>
          );
        })}
      </div>

      {selectedDay && (
        <div role="group" aria-label={formatLocalDay(selectedDay.day, locale, DAY_NAME)} className="mt-4 flex flex-wrap gap-2">
          {selectedDay.slots.map((instant) => {
            const time = formatSlotTime(instant, viewerZone, locale);
            const specialistTime = differs(instant) && businessZone ? formatSlotTime(instant, businessZone, locale) : null;
            const on = chosen(instant);
            return (
              <button
                key={instant}
                type="button"
                aria-pressed={on}
                aria-label={specialistTime ? `${time}, ${t('bookingSpecialistTime')} ${specialistTime}` : time}
                disabled={full && !on}
                onClick={() => props.onSelect(instant)}
                className={cn('ui-chip disabled:opacity-40', props.touch && 'ui-chip--touch', on && 'ui-chip--on')}
              >
                {time}
              </button>
            );
          })}
        </div>
      )}

      <p className="ui-row-desc mt-4">
        {`${t('bookingZoneYours')} (${viewerZone})`}
        {businessZone !== null && differs(props.weekFromIso) && ` · ${t('bookingZoneSpecialist')} (${businessZone})`}
      </p>

      {props.failure !== null ? (
        <div className="mt-4 space-y-3">
          <p role="alert" className="text-error text-sm">{props.failure}</p>
          <button type="button" onClick={props.onRetry} disabled={props.busy} className="ui-pill ui-pill--keep-label disabled:opacity-40">
            {t('retry')}
          </button>
        </div>
      ) : (
        <WeekNotice {...props} />
      )}
    </section>
  );
}

/** The line under a week that offers nothing, with the one action it allows. */
function WeekNotice({ emptyNotice, canGoForward, onWeek, horizonText, onMessage }: SlotPickerProps) {
  const { t } = useLanguage();
  if (emptyNotice === null) return null;
  if (emptyNotice === 'nextWeek') {
    return (
      <div className="mt-4 space-y-3">
        <p className="text-sm">{t('bookingNoSlotsWeek')}</p>
        {canGoForward && (
          <button type="button" onClick={() => onWeek(1)} className="ui-pill ui-pill--keep-label">
            {t('bookingNextWeek')}
          </button>
        )}
      </div>
    );
  }
  if (emptyNotice === 'untilHorizon' && horizonText === null) return null;
  // A bookable window always names its horizon (parseSlots); an unbookable one says why instead.
  const line = emptyNotice === 'untilHorizon'
    ? fillCopy(t('bookingNoSlotsUntilDate'), { date: horizonText })
    : t(emptyNotice === 'noSchedule' ? 'bookingNoSchedule' : 'bookingUnavailableLine');
  return (
    <div className="mt-4 space-y-3">
      <p className="text-sm">{line}</p>
      {onMessage && (
        <button type="button" onClick={onMessage} className="ui-pill ui-pill--keep-label">
          {t('serviceMessage')}
        </button>
      )}
    </div>
  );
}
