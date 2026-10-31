import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowUpRight, BadgeCheck, Calendar, CheckCircle2, Circle, Sparkles } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { openMessages } from '../../lib/desktopMessages';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { queryKeys } from '../../lib/queryKeys';
import { HUB_SECTIONS, fetchHubAnalytics, fetchHubFinance, fetchHubOverview, hubQueryKeys, type HubSection } from '../../lib/professionalHub';
import { fetchMyServices, type MyServices } from '../../lib/serviceCatalog';
import { formatBookingWhen, fillCopy, viewerTimeZone } from '../../lib/bookingTime';
import { formatMoney } from '../../lib/money';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import { HUB_SECTION_META } from './hubSections';
import { Avatar } from '../Avatar';
import { VerifiedBadge } from '../VerifiedBadge';
import {
  DashAvatar, DashBars, DashCard, DashCluster, DashFigure, DashGreeting, DashGrid, DashMeter, DashPage, DashRing, dayPart,
} from '../../dashboard/DashKit';

const GREETING = { morning: 'dashGreetingMorning', afternoon: 'dashGreetingAfternoon', evening: 'dashGreetingEvening' } as const;

/** The three steps to a bookable page, read from the specialist's own services and schedule. */
function setupSteps(myServices: MyServices) {
  return {
    schedule: myServices.ready,
    service: myServices.services.length > 0,
    approved: myServices.services.some((service) => service.status === 'active'),
  };
}

/**
 * The specialist's dashboard (the owner, 2026-10-25: "o painel do especialista deve ter também
 * Dashboard profissional como da Himmih Business … com todas cores"): the same video-style page the
 * organization has — a greeting, four figures (orange: what needs an answer first), the bookings
 * month by month, the revenue, how many bookings were confirmed, the rating, what needs attention
 * and the next sessions — then every tool of the Hub. The figures are the aggregates the Hub already
 * reads (overview, analytics, finance), each read once and shared with its own section.
 */
export function OverviewSection({ business, displayName, publicHref, onNavigate }: {
  business: HubBusinessProfile;
  displayName: string;
  publicHref: string;
  onNavigate: (section: HubSection) => void;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const viewerId = user?.id ?? '';

  const overview = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: hubQueryKeys.overview(viewerId),
    queryFn: fetchHubOverview,
    enabled: !!viewerId,
  });
  const analytics = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: hubQueryKeys.analytics(viewerId),
    queryFn: fetchHubAnalytics,
    enabled: !!viewerId,
  });
  const finance = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: hubQueryKeys.finance(viewerId),
    queryFn: fetchHubFinance,
    enabled: !!viewerId,
  });
  // Read only for the setup checklist: it shows until the schedule is ready and a service is approved.
  const services = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.myServices(viewerId),
    queryFn: fetchMyServices,
    enabled: !!viewerId,
  });

  const data = overview.isError ? undefined : overview.data;
  const stats = analytics.isError ? undefined : analytics.data;
  const money = finance.isError ? undefined : finance.data;
  const upcoming = data?.upcomingAppointments ?? [];
  const pending = data?.pendingRequests ?? 0;
  const panfiloOpen = data?.panfiloOpen ?? 0;
  const unverified = business.is_verified === false;
  const steps = services.data ? setupSteps(services.data) : null;
  const setupDone = steps !== null && steps.schedule && steps.approved;
  const stepList = steps ? [
    { key: 'schedule', done: steps.schedule, label: t('setupStepSchedule'), action: { label: t('setupStepScheduleAction'), section: 'availability' as const } },
    { key: 'service', done: steps.service, label: t('setupStepService'), action: { label: t('setupStepServiceAction'), section: 'services' as const } },
    { key: 'approved', done: steps.approved, label: t('setupStepApproved'), hint: t('setupStepApprovedDesc') },
  ] : [];
  const stepsDone = stepList.filter((step) => step.done).length;
  const locale = localeTag(language);
  const viewerTz = viewerTimeZone();
  const number = (n: number) => new Intl.NumberFormat(locale).format(Math.round(n));
  const firstName = displayName.trim().split(/\s+/)[0] || displayName;
  const loading = overview.isPending;
  const attention = pending > 0 || panfiloOpen > 0 || unverified;

  // The bookings month by month (the last six), and how the latest month compares with the one before.
  const months = (stats?.bookings_by_month ?? []).slice(-6);
  const monthBars = months.map((m) => ({
    key: m.month,
    label: new Date(`${m.month}-01T00:00:00`).toLocaleDateString(locale, { month: 'short' }),
    value: m.total,
  }));
  const last = months.at(-1)?.total ?? 0;
  const before = months.at(-2)?.total ?? 0;
  const change = before > 0 ? Math.round(((last - before) / before) * 100) : null;
  const confirmed = stats && stats.bookings_total > 0 ? (stats.bookings_approved / stats.bookings_total) * 100 : 0;
  const revenue = money?.currencyTotals ?? [];
  const main = revenue[0];
  const rating = data?.rating === null || data?.rating === undefined
    ? null
    : new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(data.rating);

  let order = 0;
  const next = () => order++;
  const skeleton = <div className="dash-skeleton" style={{ height: 28 }} />;
  const open = (name: string) => fillCopy(t('dashOpen'), { name });

  const figures: Array<{ key: string; label: string; value: number; section: HubSection }> = [
    { key: 'pending', label: t('hubDashPendingTitle'), value: pending, section: 'schedule' },
    { key: 'today', label: t('hubTodayAppointments'), value: data?.todayAppointments ?? 0, section: 'schedule' },
    { key: 'clients', label: t('hubActiveClients'), value: data?.activeClients ?? 0, section: 'clients' },
    { key: 'leads', label: t('hubNewLeads'), value: data?.newLeads ?? 0, section: 'clients' },
  ];

  const attentionCard = (index: number) => (
    <DashCard span={12} index={index}>
      <ul className="dash-rows">
        {pending > 0 && (
          <li>
            <button type="button" className="dash-row" onClick={() => onNavigate('schedule')}>
              <AlertCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--dash-accent)' }} aria-hidden="true" />
              <span className="dash-row-main dash-row-title dash-row-title--wrap">{pending} {pending === 1 ? t('hubPendingRequestOne') : t('hubPendingRequestMany')}</span>
              <span className="dash-chip dash-chip--accent">{t('hubReview')}</span>
            </button>
          </li>
        )}
        {panfiloOpen > 0 && (
          <li>
            <button type="button" className="dash-row" onClick={() => onNavigate('panfilo')}>
              <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--dash-accent)' }} aria-hidden="true" />
              <span className="dash-row-main dash-row-title dash-row-title--wrap">{panfiloOpen} {panfiloOpen === 1 ? t('panfiloInboxPendingOne') : t('panfiloInboxPendingMany')}</span>
              <span className="dash-chip dash-chip--accent">{t('hubReview')}</span>
            </button>
          </li>
        )}
        {unverified && (
          <li>
            <button type="button" className="dash-row" onClick={() => onNavigate('mypage')}>
              <BadgeCheck className="h-4 w-4 shrink-0 dash-muted-text" aria-hidden="true" />
              <span className="dash-row-main dash-row-title dash-row-title--wrap">{t('verifyOverviewPrompt')}</span>
            </button>
          </li>
        )}
      </ul>
    </DashCard>
  );

  const setupCard = (index: number) => (
    <DashCard span={12} index={index} title={t('setupChecklistTitle')} description={`${stepsDone}/${stepList.length}`}>
      <div className="flex items-center gap-4">
        <DashRing value={stepList.length > 0 ? (stepsDone / stepList.length) * 100 : 0} label={`${stepsDone}/${stepList.length}`} />
        <ul className="dash-rows min-w-0 flex-1">
          {stepList.map((step) => (
            <li key={step.key} className="dash-row dash-row--wrap" style={{ alignItems: 'flex-start' }}>
              {step.done
                ? <CheckCircle2 className="h-4 w-4 shrink-0 dash-good-text" aria-hidden="true" />
                : <Circle className="h-4 w-4 shrink-0 dash-muted-text" aria-hidden="true" />}
              <span className="dash-row-main">
                <span className="dash-row-title">{step.label}</span>
                {!step.done && step.hint && <span className="dash-row-desc" style={{ whiteSpace: 'normal' }}>{step.hint}</span>}
              </span>
              {!step.done && step.action && (
                <button type="button" className="dash-btn dash-btn--ink" onClick={() => onNavigate(step.action.section)}>{step.action.label}</button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </DashCard>
  );

  return (
    <DashPage testId="hub-dashboard">
      <DashGreeting
        text={fillCopy(t(GREETING[dayPart()]), { name: firstName })}
        subtitle={t('hubDashSubtitle')}
        actions={(
          <span className="dash-actions">
            {business.is_verified && <span className="dash-chip dash-chip--good"><VerifiedBadge size={13} /> {t('verified')}</span>}
            <button type="button" className="dash-btn dash-btn--ink" onClick={() => navigate(publicHref)}>{t('hubViewPublicPage') || 'Ver página pública'}</button>
          </span>
        )}
      />

      {overview.isError && <p role="alert" className="text-error text-sm font-semibold">{t('hubLoadError')}</p>}

      <DashGrid>
        <DashCard span={6} index={next()} lift title={displayName}
          action={<Avatar src={business.logo_url ?? ''} className="dash-photo" />}>
          <div className="dash-tiles">
            <div className="dash-tile">
              <span className="dash-tile-label">{t('hubFunnelFollowers')}</span>
              {stats ? <DashFigure value={stats.followers} format={number} small /> : skeleton}
            </div>
            <div className="dash-tile">
              <span className="dash-tile-label">{t('hubFunnelClients')}</span>
              {stats ? <DashFigure value={stats.distinct_clients} format={number} small /> : skeleton}
            </div>
          </div>
          <div className="dash-actions">
            <button type="button" className="dash-btn" onClick={() => onNavigate('mypage')}>{t('hubNavMyPage')}</button>
            <button type="button" className="dash-btn" onClick={() => onNavigate('services')}>{t('hubNavServices')}</button>
          </div>
        </DashCard>

        <DashCluster span={6}>
          {figures.map((figure, index) => (
            <DashCard key={figure.key} index={next()} lift tone={index === 0 ? 'accent' : 'default'} title={figure.label}
              action={(
                <button type="button" className="dash-icon-btn" aria-label={open(figure.label)} onClick={() => onNavigate(figure.section)}>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}>
              {loading ? skeleton : <DashFigure value={figure.value} format={number} small />}
            </DashCard>
          ))}
        </DashCluster>

        {attention && attentionCard(next())}
        {steps && !setupDone && setupCard(next())}

        <DashCard span={12} index={next()} title={t('hubBookingsByMonth')}
          action={change === null ? undefined : (
            <span className={`dash-delta ${change > 0 ? 'dash-delta--up' : change < 0 ? 'dash-delta--down' : 'dash-delta--flat'}`} title={t('hubDashVsPreviousMonth')}>
              {change > 0 ? '+' : ''}{change}%
            </span>
          )}>
          {!stats ? <div className="dash-skeleton" style={{ height: 170 }} />
            : monthBars.length === 0 || monthBars.every((bar) => bar.value === 0) ? <p className="dash-empty">{t('hubNoUpcoming')}</p>
              : <DashBars data={monthBars} label={t('hubBookingsByMonth')} format={number} />}
        </DashCard>

        <DashCard span={6} index={next()} lift title={t('hubProfessionalRevenue')}
          description={main ? `${t('hubThisMonth')} · ${main.monthBookings} ${t('hubBookingsShort')}` : undefined}
          action={<button type="button" className="dash-icon-btn" aria-label={open(t('hubProfessionalRevenue'))} onClick={() => onNavigate('finance')}>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </button>}>
          {!money ? skeleton : !main ? <p className="dash-empty">{t('hubNoRevenueYet')}</p> : (
            <>
              <DashFigure value={main.monthTotal} format={(n) => formatMoney(n, main.currency, language)} />
              <p className="dash-card-desc dash-muted-text">
                {t('hubAllTime')}: {formatMoney(main.allTimeTotal, main.currency, language)}
                {main.expectedTotal > 0 && <> · {t('financeExpected')}: {formatMoney(main.expectedTotal, main.currency, language)}</>}
              </p>
              {revenue.slice(1).map((row) => (
                <p key={row.currency} className="dash-row-desc">{row.currency}: {formatMoney(row.monthTotal, row.currency, language)}</p>
              ))}
            </>
          )}
        </DashCard>

        <DashCard span={6} index={next()} lift title={t('hubRating')}
          action={<button type="button" className="dash-icon-btn" aria-label={open(t('hubRating'))} onClick={() => onNavigate('analytics')}>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </button>}>
          {loading ? skeleton : (
            <>
              <p className="dash-figure">{rating ?? '—'}</p>
              <DashMeter value={data?.rating ?? 0} max={5} label={t('hubRating')} />
              <p className="dash-card-desc dash-muted-text">{data?.reviewsCount ?? 0} {t('hubReviews')}</p>
            </>
          )}
        </DashCard>

        <DashCard span={12} index={next()} title={t('hubDashConfirmRate')}
          description={stats ? `${number(stats.bookings_approved)} / ${number(stats.bookings_total)}` : undefined}>
          {!stats ? <div className="dash-skeleton" style={{ height: 80 }} /> : (
            <div className="flex items-center gap-4">
              <DashRing value={confirmed} label={`${Math.round(confirmed)}%`} />
              <ul className="dash-rows min-w-0 flex-1">
                <li className="dash-row"><span className="dash-row-main dash-row-title">{t('hubFunnelApproved')}</span><span className="dash-chip dash-chip--good">{number(stats.bookings_approved)}</span></li>
                <li className="dash-row"><span className="dash-row-main dash-row-title">{t('bookingStatusPending')}</span><span className="dash-chip dash-chip--accent">{number(stats.bookings_pending)}</span></li>
              </ul>
            </div>
          )}
        </DashCard>

        <DashCard span={12} index={next()} title={t('hubUpcomingAppointments')}
          action={<button type="button" className="dash-btn" onClick={() => onNavigate('schedule')}>{t('hubSeeAll')}</button>}>
          {loading ? <div className="dash-skeleton" style={{ height: 120 }} />
            : upcoming.length === 0 ? (
              <p className="dash-empty"><Calendar className="mr-2 inline h-4 w-4" aria-hidden="true" />{t('hubNoUpcoming')}</p>
            ) : (
              <ul className="dash-rows">
                {upcoming.map((appt) => (
                  <li key={appt.id}>
                    <button
                      type="button"
                      className="dash-row"
                      aria-label={`${appt.clientName || t('hubUnknownClient')} — ${t('message')}`}
                      onClick={() => (appt.clientId
                        ? openMessages(navigate, `/messages?type=user&id=${appt.clientId}`)
                        : onNavigate('schedule'))}
                    >
                      <DashAvatar name={appt.clientName || t('hubUnknownClient')} />
                      <span className="dash-row-main">
                        <span className="dash-row-title">{appt.clientName || t('hubUnknownClient')}</span>
                        <span className="dash-row-desc">{appt.serviceTitle || t('hubNoService')}</span>
                        <span className="dash-row-desc">{formatBookingWhen(appt, 'specialist', viewerTz, locale, t)}</span>
                      </span>
                      <span className={appt.status === 'approved' ? 'dash-chip dash-chip--good' : 'dash-chip dash-chip--accent'}>
                        {appt.status === 'approved' ? t('bookingStatusApproved') : t('bookingStatusPending')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </DashCard>

        <DashCard span={12} index={next()} title={t('hubYourTools') || 'As tuas ferramentas'}>
          <nav aria-label={t('hubNavLabel') || 'Secções do Hub Profissional'} className="dash-tiles">
            {HUB_SECTIONS.filter((id) => id !== 'overview').map((id) => {
              const meta = HUB_SECTION_META[id];
              const Icon = meta.icon;
              // What waits in a section, on its tile: booking requests on the Agenda, Panfilo.ai requests on Panfilo.ai.
              const waiting = id === 'schedule' ? pending : id === 'panfilo' ? panfiloOpen : 0;
              return (
                <button key={id} type="button" className="dash-tile dash-tile--count" onClick={() => onNavigate(id)}>
                  <Icon className="h-4 w-4" aria-hidden />
                  <span className="dash-tile-value">{t(meta.labelKey) || meta.fallback}</span>
                  {waiting > 0 && <span className="dash-chip dash-chip--accent dash-tile-count">{waiting}</span>}
                </button>
              );
            })}
          </nav>
        </DashCard>
      </DashGrid>
    </DashPage>
  );
}

export default OverviewSection;
