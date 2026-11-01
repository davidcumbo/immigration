import { useQuery } from '@tanstack/react-query';
import { Coins, Info, TrendingUp } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { fetchHubFinance, hubQueryKeys } from '../../lib/professionalHub';
import { formatServicePrice } from '../../lib/serviceCatalog';
import { formatMoney } from '../../lib/money';
import { fillCopy, formatLocalDay, formatSlotTime, localDayOf } from '../../lib/bookingTime';
import { DashAvatar, DashCard, DashFigure, DashGrid, DashMeter, DashPage } from '../../dashboard/DashKit';
import { OfferFailure } from './OfferKit';

/** What a booking in the recent list says about its money: earned once completed, still expected while only approved. */
const BOOKING_STATUS: Readonly<Record<string, { key: string; chip: string }>> = {
  completed: { key: 'bookingStatusCompleted', chip: 'dash-chip dash-chip--good' },
  approved: { key: 'bookingStatusApproved', chip: 'dash-chip dash-chip--accent' },
};

/**
 * Finance -- money earned from services, and nothing else.
 *
 * The owner's rule, and the reason no wallet appears here: digital money lives ONLY in the digital
 * wallet (the Migrant Market). Finance is for what the professional earns selling services, shown in
 * the currency each booking was made in. The two are never mixed, and there is no combined total
 * anywhere, not even side by side, which invited reading them as one figure.
 *
 * The figures come from hub_finance_summary(), computed by the server from each booking's own price
 * snapshot, grouped by currency. A booking without a price is free: it is counted apart, never summed.
 * Drawn in the dashboard's cards: the month's figure counting up (the first currency's in orange, the
 * main figure), how much of everything earned so far it is, then the recent bookings as rows.
 */
export function FinanceSection() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const viewerId = user?.id ?? '';

  const { data, isPending, isError, refetch } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: hubQueryKeys.finance(viewerId),
    queryFn: fetchHubFinance,
    enabled: !!viewerId,
  });

  if (isError) return <OfferFailure onRetry={() => { void refetch(); }} />;

  const locale = localeTag(language);
  const totals = data?.currencyTotals ?? [];
  const recent = data?.recent ?? [];
  const freeBookings = data?.freeBookings ?? 0;
  let order = 0;
  const next = () => order++;

  return (
    <DashPage testId="hub-finance" className="hubd-offer-page">
      <p className="dash-subtitle">{t('hubFinanceDesc')}</p>

      <DashGrid>
        {isPending ? (
          <div className="dash-skeleton dash-span-12" style={{ height: 210 }} />
        ) : totals.length === 0 ? (
          <DashCard span={12} index={next()} title={t('hubProfessionalRevenue')} description={t('hubProfessionalRevenueHint')}>
            <p className="dash-empty"><TrendingUp className="mr-2 inline h-4 w-4" aria-hidden="true" />{t('hubNoRevenueYet')}</p>
          </DashCard>
        ) : (
          totals.map((row, index) => {
            const share = row.allTimeTotal > 0 ? Math.min(100, (row.monthTotal / row.allTimeTotal) * 100) : 0;
            const money = (value: number) => formatMoney(value, row.currency, locale);
            return (
              <DashCard key={row.currency} span={12} index={next()} lift tone={index === 0 ? 'accent' : 'default'} className="hubd-offer-money"
                title={t('hubThisMonth')} action={<span className="dash-chip">{row.currency}</span>}>
                <DashFigure value={row.monthTotal} format={money} />
                <DashMeter value={share} max={100} label={t('hubThisMonth')} />
                <p className="dash-card-desc dash-muted-text">
                  {row.monthBookings} {t('hubBookingsShort')}
                  {' · '}
                  {fillCopy(t('hubFinanceShareOfTotal'), { percent: String(Math.round(share)) })}
                </p>
                <div className="dash-tiles">
                  <div className="dash-tile">
                    <span className="dash-tile-label">{t('hubAllTime')}</span>
                    <DashFigure value={row.allTimeTotal} format={money} small />
                  </div>
                  <div className="dash-tile">
                    <span className="dash-tile-label">{t('financeExpected')}</span>
                    <DashFigure value={row.expectedTotal} format={money} small />
                  </div>
                </div>
              </DashCard>
            );
          })
        )}

        {/* Free bookings are real activity, so they are said, not dropped, but they add no money. */}
        {!isPending && freeBookings > 0 && (
          <p className="hubd-offer-note dash-span-12">
            <Info size={13} aria-hidden="true" />
            <span>{t('financeFreeNote').replace('{count}', String(freeBookings))}</span>
          </p>
        )}

        <DashCard span={12} index={next()} title={t('hubRecentActivity')}>
          {isPending ? (
            <div className="dash-skeleton" style={{ height: 150 }} />
          ) : recent.length === 0 ? (
            <p className="dash-empty"><Coins className="mr-2 inline h-4 w-4" aria-hidden="true" />{t('hubNoTransactions')}</p>
          ) : (
            <ul className="dash-rows">
              {recent.map((row) => {
                const status = BOOKING_STATUS[row.status];
                const client = row.clientName || t('hubUnknownClient');
                return (
                  <li key={row.id} className="dash-row">
                    <DashAvatar name={client} />
                    <span className="dash-row-main">
                      <span className="dash-row-title">{row.serviceTitle || t('hubNoService')}</span>
                      <span className="dash-row-desc">
                        {client}
                        {' · '}
                        {formatLocalDay(localDayOf(row.startsAt, row.timeZone), locale, { day: 'numeric', month: 'short' })}
                        {' · '}
                        {formatSlotTime(row.startsAt, row.timeZone, locale)}
                      </span>
                    </span>
                    <span className="hubd-offer-amount">
                      <span className="dash-row-value">{formatServicePrice(row.price, row.currency, locale, t('serviceFree'))}</span>
                      {status && <span className={status.chip}>{t(status.key)}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </DashCard>
      </DashGrid>
    </DashPage>
  );
}

export default FinanceSection;
