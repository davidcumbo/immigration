import { useQuery } from '@tanstack/react-query';
import { Calendar, CheckCircle2, Info, Users } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchHubAnalytics, hubQueryKeys } from '../../lib/professionalHub';
import { DashCard, DashGrid, DashMeter, DashPage, DashRing } from '../../dashboard/DashKit';
import { OfferFailure } from './OfferKit';

/**
 * Analytics (deep view).
 *
 * The main Creator Dashboard overview already shows Views / Engagement / Companions,
 * Pending, Marcações por mês and Avaliação. This page keeps only what that home does
 * not repeat: confirmation rate and the follower → booking funnel, plus the views note.
 */
export function AnalyticsSection() {
  const { t, language } = useLanguage();
  const { user } = useAuth();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: hubQueryKeys.analytics(user?.id ?? ''),
    queryFn: fetchHubAnalytics,
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  if (isError) return <OfferFailure onRetry={() => { void refetch(); }} />;

  const locale = localeTag(language);
  const number = (n: number) => new Intl.NumberFormat(locale).format(Math.round(n));
  let order = 0;
  const next = () => order++;

  const confirmed = data && data.bookings_total > 0 ? (data.bookings_approved / data.bookings_total) * 100 : 0;

  const funnel = [
    { key: 'followers', label: t('hubFunnelFollowers'), value: data?.followers ?? 0, icon: Users },
    { key: 'clients', label: t('hubFunnelClients'), value: data?.distinct_clients ?? 0, icon: Users },
    { key: 'bookings', label: t('hubFunnelBookings'), value: data?.bookings_total ?? 0, icon: Calendar },
    { key: 'approved', label: t('hubFunnelApproved'), value: data?.bookings_approved ?? 0, icon: CheckCircle2 },
  ];
  const funnelTop = funnel[0].value || 1;

  return (
    <DashPage testId="hub-analytics" className="hubd-offer-page">
      <p className="dash-subtitle">{t('hubAnalyticsDesc')}</p>

      <DashGrid>
        <DashCard span={12} index={next()} lift title={t('hubDashConfirmRate')}
          description={data ? `${number(data.bookings_approved)} / ${number(data.bookings_total)}` : undefined}>
          {!data ? <div className="dash-skeleton" style={{ height: 80 }} /> : (
            <div className="flex items-center gap-4">
              <DashRing value={confirmed} label={`${Math.round(confirmed)}%`} />
              <ul className="dash-rows min-w-0 flex-1">
                <li className="dash-row"><span className="dash-row-main dash-row-title">{t('hubFunnelApproved')}</span><span className="dash-chip dash-chip--good">{number(data.bookings_approved)}</span></li>
                <li className="dash-row"><span className="dash-row-main dash-row-title">{t('bookingStatusPending')}</span><span className="dash-chip dash-chip--accent">{number(data.bookings_pending)}</span></li>
              </ul>
            </div>
          )}
        </DashCard>

        <DashCard span={12} index={next()} title={t('hubFunnel')}>
          {isLoading ? <div className="dash-skeleton" style={{ height: 200 }} /> : (
            <ul className="dash-rows">
              {funnel.map((step) => {
                const Icon = step.icon;
                return (
                  <li key={step.key} className="dash-row hubd-offer-step">
                    <Icon className="h-4 w-4 shrink-0 dash-muted-text" aria-hidden="true" />
                    <span className="dash-row-main dash-row-title">{step.label}</span>
                    <span className="dash-row-value">{number(step.value)}</span>
                    <DashMeter value={step.value} max={funnelTop} label={step.label} />
                  </li>
                );
              })}
            </ul>
          )}
        </DashCard>

        <p className="hubd-offer-note dash-span-12">
          <Info size={13} aria-hidden="true" />
          <span>{t('hubCreatorViewsNote')}</span>
        </p>
      </DashGrid>
    </DashPage>
  );
}

export default AnalyticsSection;
