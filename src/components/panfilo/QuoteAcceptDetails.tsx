import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { fillCopy, formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import { localeTag } from '../../lib/i18n/language';
import { RESERVATIONS_PATH } from '../../lib/panfiloPlatform';
import type { QuoteAcceptProposalPreview } from '../../lib/relocationClient';
import { BookingReviewRows } from '../booking/BookingReviewRows';
import { formatDate } from '../relocation/format';

/**
 * The quote Panfilo.ai asks the member to accept (Modo PANFILO.ai): the booking's own review — what,
 * with whom (when the page has a name), when in the member's zone, how long, how much, how it is
 * confirmed — plus what is particular to a negotiated quote: whether the price includes taxes, until
 * when the offer stands, that the payment is agreed with the specialist, that accepting reveals the
 * member's name and closes the other quotes of the request. The terms come from the quote row the
 * server signed, never from a model.
 */
export function QuoteAcceptDetails({ preview }: { preview: QuoteAcceptProposalPreview }) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const zone = viewerTimeZone();
  const when = formatBookingWhen(
    { startsAt: preview.startsAt, endsAt: preview.endsAt, timeZone: preview.timeZone, customerTimeZone: zone, zoneAssumed: false },
    'customer',
    zone,
    locale,
    t,
  );
  return (
    <div className="space-y-3">
      <BookingReviewRows
        title={preview.title ?? t('bookingPanfiloTitleFallback')}
        specialist={preview.specialist}
        mode={preview.mode}
        when={when}
        minutes={preview.minutes}
        price={preview.price}
        currency={preview.currency}
        confirmation={preview.confirmation}
        customerZone={zone}
        extraRows={[[t('panfiloQuoteRowTaxes'), t(preview.includesTaxes ? 'panfiloQuoteAcceptTaxesYes' : 'panfiloQuoteAcceptTaxesNo')]]}
        extraNotes={[
          fillCopy(t('panfiloQuoteAcceptNegotiated'), { date: formatDate(preview.validUntil, locale, true) }),
          t('panfiloQuoteAcceptPayment'),
          t('panfiloQuoteAcceptReveal'),
          t('panfiloQuoteAcceptCloses'),
        ]}
      />
      <p className="text-xs font-semibold leading-5 text-muted-foreground">
        {t('panfiloBookingWhere')}{' '}
        <Link to={RESERVATIONS_PATH} className="font-bold text-accent no-underline">{t('myReservations')}</Link>
      </p>
    </div>
  );
}
