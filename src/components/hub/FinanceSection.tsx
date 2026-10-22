import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Coins, TrendingUp } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { fetchHubFinance, hubQueryKeys } from '../../lib/professionalHub';
import { formatServicePrice } from '../../lib/serviceCatalog';
import { formatMoney } from '../../lib/money';
import { formatLocalDay, formatSlotTime, localDayOf } from '../../lib/bookingTime';
import {
  SectionHeading, HubCard, EmptyState, MetricSkeletons, RowSkeletons, StatusBadge,
} from './HubPrimitives';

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
 */
export function FinanceSection() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const viewerId = user?.id ?? '';

  const { data, isPending, isError } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: hubQueryKeys.finance(viewerId),
    queryFn: fetchHubFinance,
    enabled: !!viewerId,
  });

  if (isError) {
    return <EmptyState icon={<AlertCircle size={16} />} title={t('hubLoadError')} />;
  }

  const locale = localeTag(language);
  const totals = data?.currencyTotals ?? [];
  const recent = data?.recent ?? [];
  const freeBookings = data?.freeBookings ?? 0;

  return (
    <div className="space-y-8">
      <p className="text-sm font-semibold text-muted-foreground">{t('hubFinanceDesc')}</p>

      {/* ---------------- Professional activity ---------------- */}
      <section>
        <SectionHeading
          title={t('hubProfessionalRevenue')}
          description={t('hubProfessionalRevenueHint')}
        />

        {isPending ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <MetricSkeletons count={3} />
          </div>
        ) : totals.length === 0 ? (
          <EmptyState
            icon={<TrendingUp size={16} />}
            title={t('hubNoRevenueYet')}
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {totals.map((row) => (
              <div key={row.currency} className="bg-surface border border-border rounded-sm p-3 sm:p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-muted-foreground truncate">{t('hubThisMonth')}</span>
                  <StatusBadge label={row.currency} tone="accent" />
                </div>
                <div className="text-2xl sm:text-3xl font-semibold text-foreground leading-none tabular-nums break-words">
                  {formatMoney(row.monthTotal, row.currency, locale)}
                </div>
                <div className="text-xs font-bold text-muted-foreground mt-2">
                  {row.monthBookings} {t('hubBookingsShort')}
                  {' · '}
                  {t('hubAllTime')}: {formatMoney(row.allTimeTotal, row.currency, locale)}
                </div>
                <div className="text-xs font-bold text-muted-foreground mt-1">
                  {t('financeExpected')}: {formatMoney(row.expectedTotal, row.currency, locale)}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Free bookings are real activity, so they are said, not dropped, but they add no money. */}
        {!isPending && freeBookings > 0 && (
          <p className="text-xs font-bold text-muted-foreground mt-3">
            {t('financeFreeNote').replace('{count}', String(freeBookings))}
          </p>
        )}
      </section>

      {/* ---------------- History ---------------- */}
      <section>
        <SectionHeading title={t('hubRecentActivity')} />

        <HubCard>
          {isPending ? (
            <RowSkeletons count={4} />
          ) : recent.length === 0 ? (
            <div className="p-3">
              <EmptyState
                icon={<Coins size={16} />}
                title={t('hubNoTransactions')}
              />
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {recent.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {row.serviceTitle || t('hubNoService')}
                    </p>
                    <p className="text-xs font-bold text-muted-foreground truncate mt-0.5">
                      {row.clientName || t('hubUnknownClient')}
                      {' · '}
                      {formatLocalDay(localDayOf(row.startsAt, row.timeZone), locale, { day: 'numeric', month: 'short' })}
                      {' · '}
                      {formatSlotTime(row.startsAt, row.timeZone, locale)}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-accent shrink-0 tabular-nums">
                    {formatServicePrice(row.price, row.currency, locale, t('serviceFree'))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </HubCard>
      </section>
    </div>
  );
}

export default FinanceSection;
