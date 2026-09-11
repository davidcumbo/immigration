import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Coins, TrendingUp } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchHubFinance, hubQueryKeys } from '../../lib/professionalHub';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import {
  SectionHeading, HubCard, EmptyState, MetricSkeletons, RowSkeletons,
  StatusBadge,
} from './HubPrimitives';

/**
 * Finance -- money earned from services, and nothing else.
 *
 * The owner's rule, and the reason no wallet appears here: digital money lives
 * ONLY in the digital wallet (the Migrant Market). Finance is for what the
 * professional earns selling services, shown in the currency each service was
 * actually created in. The two are never mixed, and there is no combined total
 * anywhere -- not even side by side, which invited reading them as one figure.
 *
 * Revenue comes from hub_finance_summary(), computed in SQL from approved and
 * completed bookings priced by the service booked, grouped by currency.
 * services.price is free text and the platform has no FX layer, so a single
 * blended number across currencies would be invented rather than measured.
 */
export function FinanceSection({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const { user } = useAuth();

  const { data, isLoading, isError } = useQuery({
    queryKey: hubQueryKeys.finance(user?.id ?? ''),
    queryFn: fetchHubFinance,
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  if (isError) {
    return (
      <EmptyState
        icon={<AlertCircle size={16} />}
        title={t('hubLoadError') || 'Não foi possível carregar os dados. Tente novamente.'}
      />
    );
  }

  const totals = data?.currency_totals ?? [];

  const formatAmount = (value: number | null) =>
    value == null
      ? '—'
      : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);

  return (
    <div className="space-y-8">
      <p className="text-sm font-semibold text-muted-foreground">
        {t('hubFinanceDesc')
          || 'Atividade profissional e Panfilos são contabilidades separadas e nunca são somadas.'}
      </p>

      {/* ---------------- Professional activity ---------------- */}
      <section>
        <SectionHeading
          title={t('hubProfessionalRevenue') || 'Receita profissional'}
          description={t('hubProfessionalRevenueHint') || undefined}
        />

        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <MetricSkeletons count={3} />
          </div>
        ) : totals.length === 0 ? (
          <EmptyState
            icon={<TrendingUp size={16} />}
            title={t('hubNoRevenueYet') || 'Ainda não há marcações aprovadas com preço.'}
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {totals.map((row) => (
              <div key={row.currency} className="bg-surface border border-border rounded-sm p-3 sm:p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-muted-foreground truncate">
                    {t('hubThisMonth') || 'Este mês'}
                  </span>
                  <StatusBadge label={row.currency} tone="accent" />
                </div>
                <div className="text-2xl sm:text-3xl font-semibold text-foreground leading-none tabular-nums break-words">
                  {formatAmount(row.month_total)}
                </div>
                <div className="text-xs font-bold text-muted-foreground mt-2">
                  {row.month_bookings} {t('hubBookingsShort') || 'marcações'}
                  {' · '}
                  {t('hubAllTime') || 'Total'}: {formatAmount(row.all_time_total)}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Honest about what the estimate cannot see, rather than dropping it silently. */}
        {!isLoading && (data?.unpriced_bookings ?? 0) > 0 && (
          <p className="text-xs font-bold text-muted-foreground mt-3">
            {data?.unpriced_bookings} {t('hubUnpricedBookings') || 'marcações sem preço associado não estão incluídas.'}
          </p>
        )}
      </section>

      {/* ---------------- History ---------------- */}
      <section>
        <SectionHeading title={t('hubRecentActivity') || 'Atividade recente'} />

        <HubCard>
          {isLoading ? (
            <RowSkeletons count={4} />
          ) : (data?.recent?.length ?? 0) === 0 ? (
            <div className="p-3">
              <EmptyState
                icon={<Coins size={16} />}
                title={t('hubNoTransactions') || 'Sem movimentos.'}
              />
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {data!.recent.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {row.service_title || t('hubNoService') || 'Sem serviço'}
                    </p>
                    <p className="text-xs font-bold text-muted-foreground truncate mt-0.5">
                      {row.client_name || t('hubUnknownClient') || 'Cliente'}
                      {row.booking_date ? ` · ${row.booking_date}` : ''}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-accent shrink-0 tabular-nums">
                    {row.service_price ? `${row.service_price} ${row.currency}` : '—'}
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
