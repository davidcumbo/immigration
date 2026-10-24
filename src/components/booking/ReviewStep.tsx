import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import type { BookingMode } from '../../lib/bookings';
import type { ServicePublic } from '../../lib/serviceCatalog';
import { StepTitle } from './StepTitle';
import { BookingReviewRows } from './BookingReviewRows';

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
  const { t } = useLanguage();

  return (
    <section className="space-y-5">
      <StepTitle titleRef={titleRef}>{t('bookingStepReview')}</StepTitle>

      <BookingReviewRows
        title={service.title}
        mode={mode}
        when={when}
        minutes={service.sessionMinutes}
        price={service.price}
        currency={service.currency}
        confirmation={service.confirmation}
        customerZone={customerZone}
      />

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
