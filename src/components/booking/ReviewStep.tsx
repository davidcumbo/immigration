import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import type { BookingMode } from '../../lib/bookings';
import type { ServicePublic } from '../../lib/serviceCatalog';
import { formatServicePrice, formatSession } from '../../lib/serviceCatalog';
import { localeTag } from '../../lib/i18n/language';
import { fillCopy } from '../../lib/bookingTime';
import { StepTitle } from './StepTitle';

/** The longest note the server keeps: 500 characters, after trimming (booking_note_invalid past it). */
const NOTE_MAX_LENGTH = 500;

/**
 * The last look before the request is sent: what is being booked, how it will be confirmed, and what
 * the customer should know about payment and video. Every line states a rule the server enforces.
 */
export function ReviewStep({ titleRef, service, mode, when, customerZone, note, onNote }: {
  titleRef: React.RefObject<HTMLHeadingElement | null>;
  service: ServicePublic;
  mode: BookingMode;
  /** The moment, read in the customer's zone (formatBookingWhen). */
  when: string;
  /** The device's zone, which the request carries so the specialist also sees the customer's clock. */
  customerZone: string;
  note: string;
  onNote: (text: string) => void;
}) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const paid = service.price > 0;
  const rows: Array<[string, string]> = [
    [t('bookingReviewService'), service.title],
    [t('bookingReviewMode'), t(mode === 'video' ? 'bookingModeVideo' : 'bookingModeStandard')],
    [t('bookingReviewWhen'), when],
    [t('bookingReviewDuration'), formatSession(service.sessionMinutes, locale)],
    [t('bookingReviewPrice'), formatServicePrice(service.price, service.currency, locale, t('serviceFree'))],
    [t('bookingReviewConfirmation'), t(service.confirmation === 'auto' ? 'bookingConfirmImmediate' : 'bookingConfirmBySpecialist')],
  ];

  return (
    <section className="space-y-5">
      <StepTitle titleRef={titleRef}>{t('bookingStepReview')}</StepTitle>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="ui-row-desc">{label}</dt>
            <dd className="font-semibold">{value}</dd>
          </React.Fragment>
        ))}
      </dl>

      <ul className="ui-row-desc list-disc space-y-1 pl-5">
        {paid && <li>{t('bookingPaymentNote')}</li>}
        {service.confirmation === 'manual' && <li>{t('bookingHoldNote')}</li>}
        {mode === 'video' && <li>{t('bookingVideoNote')}</li>}
        {/* The zone goes with the request (createBooking): the customer is told before sending it. */}
        <li>{fillCopy(t('bookingZoneShared'), { zone: customerZone })}</li>
      </ul>

      <label className="block">
        <span className="ui-field-label mb-2 block">{t('bookingNoteLabel')}</span>
        <textarea
          value={note}
          maxLength={NOTE_MAX_LENGTH}
          rows={3}
          onChange={(event) => onNote(event.target.value)}
          className="ui-input w-full"
        />
        <span className="ui-row-desc block text-right">{`${note.length}/${NOTE_MAX_LENGTH}`}</span>
      </label>
    </section>
  );
}
