import { useQuery } from '@tanstack/react-query';
import { Calendar, CheckCircle2, Info, Users } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { fetchHubAnalytics, hubQueryKeys } from '../../lib/professionalHub';
import { DashBars, DashCard, DashCluster, DashFigure, DashGrid, DashMeter, DashPage, DashRing } from '../../dashboard/DashKit';
import { OfferFailure } from './OfferKit';

/**
 * Analytics.
 *
 * Only metrics the platform actually measures today appear as numbers. Page
 * views and search impressions are NOT measured anywhere in this codebase, so
 * instead of rendering a comforting 0 the section says plainly that they are
 * not measured yet -- a fake zero is worse than an honest gap.
 *
 * Drawn the way the panel's overview is: four counting figures (what waits for an answer in orange),
 * the bookings month by month against the month before, the rating, how many bookings were confirmed
 * and the path from follower to confirmed booking -- all from the one aggregate the Hub already reads.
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
  const skeleton = <div className="dash-skeleton" style={{ height: 28 }} />;
  const figure = (value: number | undefined) => (value === undefined ? skeleton : <DashFigure value={value} format={number} small />);
  let order = 0;
  const next = () => order++;

  // The bookings month by month, and how the latest month compares with the one before.
  const months = data?.bookings_by_month ?? [];
  const monthBars = months.map((m) => ({
    key: m.month,
    label: new Date(`${m.month}-01T00:00:00`).toLocaleDateString(locale, { month: 'short' }),
    value: m.total,
  }));
  const last = months.at(-1)?.total ?? 0;
  const before = months.at(-2)?.total ?? 0;
  const change = before > 0 ? Math.round(((last - before) / before) * 100) : null;
  const confirmed = data && data.bookings_total > 0 ? (data.bookings_approved / data.bookings_total) * 100 : 0;
  const rating = data?.rating == null
    ? null
    : new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(data.rating);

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
        <DashCluster span={12}>
          <DashCard index={next()} lift title={t('hubFunnelFollowers')}>{figure(data?.followers)}</DashCard>
          <DashCard index={next()} lift title={t('hubFunnelClients')}>{figure(data?.distinct_clients)}</DashCard>
          <DashCard index={next()} lift title={t('hubFunnelBookings')}>{figure(data?.bookings_total)}</DashCard>
          <DashCard index={next()} lift tone={data && data.bookings_pending > 0 ? 'accent' : 'default'} title={t('bookingStatusPending')}>
            {figure(data?.bookings_pending)}
          </DashCard>
        </DashCluster>

        <DashCard span={12} index={next()} title={t('hubBookingsByMonth')}
          action={change === null ? undefined : (
            <span className={`dash-delta ${change > 0 ? 'dash-delta--up' : change < 0 ? 'dash-delta--down' : 'dash-delta--flat'}`} title={t('hubDashVsPreviousMonth')}>
              {change > 0 ? '+' : ''}{change}%
            </span>
          )}>
          {isLoading ? <div className="dash-skeleton" style={{ height: 170 }} />
            : monthBars.length === 0 || monthBars.every((bar) => bar.value === 0) ? <p className="dash-empty">{t('hubNoBookingsYet')}</p>
              : <DashBars data={monthBars} label={t('hubBookingsByMonth')} format={number} />}
        </DashCard>

        <DashCard span={6} index={next()} lift title={t('hubRating')}>
          {isLoading ? skeleton : (
            <>
              <p className="dash-figure">{rating ?? '—'}</p>
              <DashMeter value={data?.rating ?? 0} max={5} label={t('hubRating')} />
              <p className="dash-card-desc dash-muted-text">{data?.reviews_count ?? 0} {t('hubReviews')}</p>
            </>
          )}
        </DashCard>

        <DashCard span={6} index={next()} lift title={t('hubDashConfirmRate')}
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

        {/* The gap is stated, not papered over with a zero. */}
        <p className="hubd-offer-note dash-span-12">
          <Info size={13} aria-hidden="true" />
          <span>{t('hubViewsNotMeasured')}</span>
        </p>
      </DashGrid>
    </DashPage>
  );
}

export default AnalyticsSection;
