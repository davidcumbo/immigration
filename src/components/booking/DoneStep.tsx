import React from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import type { BookingItem } from '../../lib/bookings';
import type { CalendarEvent } from '../../lib/calendar';
import { AddToCalendarButton } from '../AddToCalendarButton';
import { StepTitle } from './StepTitle';

/**
 * The end of the flow, for a request that was sent or a booking that was confirmed. The calendar
 * button appears only when the server says the booking can be added (item.can.calendar).
 */
export function DoneStep({ titleRef, item, when, calendarEvent, onDone }: {
  titleRef: React.RefObject<HTMLHeadingElement | null>;
  item: BookingItem;
  when: string;
  calendarEvent: CalendarEvent | null;
  /** Closes the flow when the customer goes to their bookings. */
  onDone: () => void;
}) {
  const { t } = useLanguage();
  const pending = item.status === 'pending'
    || item.status === 'pending_payment'
    || item.status === 'pending_approval';
  return (
    <section className="space-y-4 text-center">
      <StepTitle titleRef={titleRef}>{t(pending ? 'bookingSentTitle' : 'bookingConfirmedTitle')}</StepTitle>
      <p className="text-sm font-semibold">{when}</p>
      {pending && <p className="ui-row-desc">{t('bookingNotifyLine')}</p>}
      <div className="flex flex-col items-center gap-2">
        {calendarEvent && <AddToCalendarButton event={calendarEvent} />}
        <Link to="/reservations" onClick={onDone} className="ui-pill ui-pill--primary ui-pill--keep-label">
          {t('bookingSeeMine')}
        </Link>
      </div>
    </section>
  );
}
