import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import type { QuoteAdjustProposalPreview } from '../../lib/relocationClient';
import { formatServicePrice, formatSession } from '../../lib/serviceCatalog';
import { ReviewRows } from '../booking/BookingReviewRows';

/**
 * The adjustment Panfilo.ai asks the member to send to one specialist (Modo PANFILO.ai): who, when the
 * page has a name, and the targets, nothing else — a price the member named in the quote's own
 * currency, another length, other times. An adjustment carries no text, and each specialist gets one round.
 */
export function QuoteAdjustDetails({ preview }: { preview: QuoteAdjustProposalPreview }) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const rows: Array<[string, string]> = [
    ...(preview.specialist !== null ? [[t('specialist'), preview.specialist] as [string, string]] : []),
    ...(preview.targetPrice !== null ? [[t('panfiloQuoteAdjustPrice'), formatServicePrice(preview.targetPrice, preview.currency, locale, t('serviceFree'))] as [string, string]] : []),
    ...(preview.targetMinutes !== null ? [[t('panfiloQuoteAdjustMinutes'), formatSession(preview.targetMinutes, locale)] as [string, string]] : []),
    ...(preview.otherTimes ? [[t('panfiloQuoteAdjustOtherTimes'), t('yes')] as [string, string]] : []),
  ];
  return (
    <div className="space-y-3">
      <ReviewRows rows={rows} />
      <p className="ui-row-desc">{t('panfiloQuoteAdjustOnce')}</p>
    </div>
  );
}
