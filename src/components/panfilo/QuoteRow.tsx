import { useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { fillCopy, formatLocalDay, formatSlotTime, localDayOf, sameOffsetAt, viewerTimeZone } from '../../lib/bookingTime';
import { localeTag } from '../../lib/i18n/language';
import type { PanfiloQuote, PanfiloQuoteStatus } from '../../lib/panfiloQuotes';
import { formatServicePrice, formatSession, formatTurnaround } from '../../lib/serviceCatalog';
import { cn } from '../../lib/utils';
import { HubButton } from '../hub/HubPrimitives';
import { formatDate } from '../relocation/format';

/** What a quote that is no longer an offer says of itself; an active quote says nothing (its facts are the offer). */
const QUOTE_STATUS_KEYS: Readonly<Partial<Record<PanfiloQuoteStatus, string>>> = {
  accepted: 'panfiloRecipientAccepted',
  superseded: 'panfiloQuoteRowSuperseded',
  expired: 'panfiloQuoteRowExpired',
  withdrawn: 'panfiloRecipientWithdrawn',
  not_chosen: 'panfiloRecipientNotChosen',
};

const DAY_OPTIONS: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };

/**
 * One quote as the member reads it (Modo PANFILO.ai): the price with its currency and tax rule, the
 * length, the mode, the times offered in the member's own zone — and the specialist's clock when it
 * differs — how long the offer stands, whether accepting books at once, the turnaround, and the
 * specialist's note as plain text. Everything is the quote row the server holds; nothing is
 * computed here but words. Choosing is a time pill and then "Escolher": the acceptance card the
 * server signs is what the member confirms, never this row.
 */
export function QuoteRow({ quote, cheapest, busy, onChoose, onAskAdjust }: {
  quote: PanfiloQuote;
  /** The lowest price on the same basis among the request's active quotes (compareQuotes). */
  cheapest: boolean;
  busy: boolean;
  /** Present while the quote may be chosen: an open request, an active quote. */
  onChoose?: (quote: PanfiloQuote, startsAt: string) => void;
  /** Present while one adjustment may still be asked of this specialist. */
  onAskAdjust?: (quote: PanfiloQuote) => void;
}) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const zone = viewerTimeZone();
  const [chosenTime, setChosenTime] = useState<string | null>(null);
  const statusKey = QUOTE_STATUS_KEYS[quote.status];
  const turnaround = formatTurnaround(quote.turnaroundValue, quote.turnaroundUnit, t);
  const facts: Array<[string, string]> = [
    [t('panfiloQuoteRowPrice'), formatServicePrice(quote.price, quote.currency, locale, t('serviceFree'))],
    ...(quote.price > 0 ? [[t('panfiloQuoteRowTaxes'), t(quote.priceIncludesTaxes ? 'panfiloQuoteAcceptTaxesYes' : 'panfiloQuoteAcceptTaxesNo')] as [string, string]] : []),
    [t('panfiloQuoteRowDuration'), formatSession(quote.durationMinutes, locale)],
    [t('panfiloQuoteRowMode'), t(quote.mode === 'video' ? 'bookingModeVideo' : 'bookingModeStandard')],
    [t('panfiloQuoteRowValidUntil'), formatDate(quote.validUntil, locale, true)],
    [t('panfiloQuoteRowMayBook'), t(quote.panfiloMayBook ? 'panfiloQuoteRowMayBookYes' : 'panfiloQuoteRowMayBookNo')],
    ...(turnaround ? [[t('panfiloQuoteRowTurnaround'), turnaround] as [string, string]] : []),
  ];
  const timeLabel = (iso: string) => {
    const own = `${formatLocalDay(localDayOf(iso, zone), locale, DAY_OPTIONS)}, ${formatSlotTime(iso, zone, locale)}`;
    return sameOffsetAt(iso, zone, quote.timeZone) ? own : `${own} (${t('bookingWhenSpecialist')} ${formatSlotTime(iso, quote.timeZone, locale)})`;
  };

  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-foreground">{fillCopy(t('panfiloQuoteRowVersion'), { n: String(quote.version) })}</span>
        {cheapest && <span className="ui-chip ui-chip--sm">{t('panfiloCheapest')}</span>}
        {statusKey && <span className="ui-chip ui-chip--sm">{t(statusKey)}</span>}
      </div>

      <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="ui-row-desc">{label}</dt>
            <dd className="break-words font-semibold text-foreground">{value}</dd>
          </div>
        ))}
      </dl>

      <p className="ui-row-desc mt-3">{onChoose ? t('panfiloQuoteChooseTime') : t('panfiloQuoteRowTimes')}</p>
      <div className="ui-chips mt-1">
        {quote.proposedTimes.map((iso) => (onChoose
          ? (
            <button
              key={iso}
              type="button"
              aria-pressed={chosenTime === iso}
              disabled={busy}
              onClick={() => setChosenTime(iso)}
              className={cn('ui-chip ui-chip--touch', chosenTime === iso && 'ui-chip--on')}
            >
              {timeLabel(iso)}
            </button>
          )
          : <span key={iso} className="ui-chip">{timeLabel(iso)}</span>))}
      </div>

      {quote.note && (
        <div className="mt-3">
          <p className="ui-row-desc">{t('panfiloQuoteRowNote')}</p>
          {/* The specialist's words as text: never HTML, never a link, never read by a model. */}
          <p className="mt-1 whitespace-pre-line break-words text-sm text-foreground">{quote.note}</p>
        </div>
      )}

      {(onChoose || onAskAdjust) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {onChoose && (
            <HubButton variant="primary" disabled={busy || chosenTime === null} onClick={() => { if (chosenTime) onChoose(quote, chosenTime); }}>
              {t('panfiloQuoteChoose')}
            </HubButton>
          )}
          {onAskAdjust && (
            <HubButton disabled={busy} onClick={() => onAskAdjust(quote)}>{t('panfiloQuoteAskAdjust')}</HubButton>
          )}
        </div>
      )}
    </div>
  );
}
