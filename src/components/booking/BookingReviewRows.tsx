import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import type { BookingMode } from '../../lib/bookings';
import { formatServicePrice, formatSession, type ServiceConfirmation } from '../../lib/serviceCatalog';
import { localeTag } from '../../lib/i18n/language';
import { fillCopy } from '../../lib/bookingTime';

/** A review's lines, label and value: what a member reads before confirming — a booking, or a change Panfilo.ai proposes. */
export function ReviewRows({ rows }: { rows: ReadonlyArray<readonly [string, string]> }) {
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <React.Fragment key={label}>
          <dt className="ui-row-desc">{label}</dt>
          <dd className="min-w-0 break-words font-semibold">{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

/**
 * What is being booked, line by line, and what the customer should know about payment, the hold and
 * video. The last look before a request made on the specialist's page (ReviewStep) and the card
 * Panfilo.ai shows before it books for the member (AssistantProposals) are this same block, so the
 * two can never say different things. Every line states a rule the server enforces.
 */
export function BookingReviewRows({ title, specialist, mode, when, minutes, price, currency, confirmation, customerZone }: {
  title: string;
  /** The specialist's name, when the screen has not already said whose page this is. */
  specialist?: string | null;
  mode: BookingMode;
  /** The moment, read in the customer's zone (formatBookingWhen). */
  when: string;
  minutes: number;
  price: number | null;
  currency: string | null;
  confirmation: ServiceConfirmation;
  /** The device's zone, which the request carries so the specialist also sees the customer's clock. */
  customerZone: string;
}) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const paid = (price ?? 0) > 0;
  const rows: Array<[string, string]> = [
    [t('bookingReviewService'), title],
    ...(specialist ? [[t('specialist'), specialist] as [string, string]] : []),
    [t('bookingReviewMode'), t(mode === 'video' ? 'bookingModeVideo' : 'bookingModeStandard')],
    [t('bookingReviewWhen'), when],
    [t('bookingReviewDuration'), formatSession(minutes, locale)],
    [t('bookingReviewPrice'), formatServicePrice(price, currency, locale, t('serviceFree'))],
    [t('bookingReviewConfirmation'), t(confirmation === 'auto' ? 'bookingConfirmImmediate' : 'bookingConfirmBySpecialist')],
  ];

  return (
    <>
      <ReviewRows rows={rows} />

      <ul className="ui-row-desc list-disc space-y-1 pl-5">
        {paid && <li>{t('bookingPaymentNote')}</li>}
        {confirmation === 'manual' && <li>{t('bookingHoldNote')}</li>}
        {mode === 'video' && <li>{t('bookingVideoNote')}</li>}
        {/* The zone goes with the request (createBooking): the customer is told before sending it. */}
        <li>{fillCopy(t('bookingZoneShared'), { zone: customerZone })}</li>
      </ul>
    </>
  );
}
