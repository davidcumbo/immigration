import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck, BookOpen, Calendar, CheckCircle2, ChevronRight, Circle,
  Globe2, HeartHandshake, Megaphone, MessageSquare, Package, Search, Settings, Star, Users, Wallet,
} from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { queryKeys } from '../../lib/queryKeys';
import { HUB_SECTIONS, fetchHubAnalytics, fetchHubFinance, fetchHubOverview, hubQueryKeys, type HubSection } from '../../lib/professionalHub';
import { fetchMyServices, type MyServices } from '../../lib/serviceCatalog';
import { fillCopy, formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import { formatMoney } from '../../lib/money';
import { formatRelativeTime } from '../../lib/utils';
import { hubLatestPostPreview } from '../../lib/hubLatestPostPreview';
import { fetchPlaybackTokens, type ShortPlaybackToken } from '../../lib/shortsClient';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import { HUB_SECTION_META } from './hubSections';
import { HubLatestPostFace } from './HubLatestPostFace';
import { Avatar } from '../Avatar';
import { VerifiedBadge } from '../VerifiedBadge';
import { DashBars, DashMeter, DashPage, DashRing, type DashRingTone } from '../../dashboard/DashKit';

type PanelTab = 'analytics' | 'content' | 'community' | 'services' | 'monetize';
type Period = '28d' | '7d' | 'today';
type IconTone = 'blue' | 'purple' | 'pink' | 'accent' | 'good';

const PANEL_TABS: ReadonlyArray<{ id: PanelTab; labelKey: string; fallback: string }> = [
  { id: 'analytics', labelKey: 'hubNavAnalytics', fallback: 'Analytics' },
  { id: 'content', labelKey: 'hubNavContent', fallback: 'Content' },
  { id: 'community', labelKey: 'hubCreatorCommunity', fallback: 'Community' },
  { id: 'services', labelKey: 'hubNavServices', fallback: 'Services' },
  { id: 'monetize', labelKey: 'hubCreatorMonetize', fallback: 'Monetize' },
];

const PERIODS: ReadonlyArray<{ id: Period; labelKey: string; fallback: string }> = [
  { id: '28d', labelKey: 'hubCreatorPeriod28', fallback: '28 days' },
  { id: '7d', labelKey: 'hubCreatorPeriod7', fallback: '7 days' },
  { id: 'today', labelKey: 'hubCreatorPeriodToday', fallback: 'Today' },
];

const WEEK_GOALS = { posts: 7, stories: 14, appointments: 10 } as const;

const OTHER_EXCLUDE = new Set<HubSection>(['overview', 'finance', 'services', 'panfilo', 'mypage', 'messages']);

/** The three steps to a bookable page, read from the specialist's own services and schedule. */
function setupSteps(myServices: MyServices) {
  return {
    schedule: myServices.ready,
    service: myServices.services.length > 0,
    approved: myServices.services.some((service) => service.status === 'active'),
  };
}

function weekShare(done: number, goal: number): number {
  if (goal <= 0) return 0;
  return Math.min(100, (Math.max(0, done) / goal) * 100);
}

function deltaClass(change: number | null): string {
  if (change === null || change === 0) return 'dash-delta dash-delta--flat';
  return change > 0 ? 'dash-delta dash-delta--up' : 'dash-delta dash-delta--down';
}

function formatDelta(change: number | null): string {
  if (change === null) return '↑ 0%';
  const arrow = change > 0 ? '↑' : change < 0 ? '↓' : '↑';
  return `${arrow} ${Math.abs(change)}%`;
}

function toneIconClass(base: string, tone: IconTone): string {
  return tone === 'blue' ? base : `${base} ${base}--${tone}`;
}

/**
 * The specialist's dashboard (the owner, 2026-10-25 / 2026-12-06): Creator Dashboard layout —
 * Analytics / Content / Community / Services / Monetize / Other — with the kit's information colours
 * inside `.dash`, reading only the Hub aggregates already on the panel (no new database calls).
 */
export function OverviewSection({ business, displayName, publicHref, onNavigate, toolQuery = '' }: {
  business: HubBusinessProfile;
  displayName: string;
  publicHref: string;
  onNavigate: (section: HubSection) => void;
  /** Filters Monetize / Other tool cards from the panel header lupa. */
  toolQuery?: string;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const viewerId = user?.id ?? '';
  const [tab, setTab] = useState<PanelTab>('analytics');
  const [period, setPeriod] = useState<Period>('28d');
  const analyticsRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const communityRef = useRef<HTMLElement>(null);
  const servicesRef = useRef<HTMLElement>(null);
  const monetizeRef = useRef<HTMLElement>(null);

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
  const services = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.myServices(viewerId),
    queryFn: fetchMyServices,
    enabled: !!viewerId,
  });

  const data = overview.isError ? undefined : overview.data;
  const stats = analytics.isError ? undefined : analytics.data;
  const money = finance.isError ? undefined : finance.data;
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
  const number = (n: number) => new Intl.NumberFormat(locale).format(Math.round(n));
  const loading = overview.isPending;
  const updateCount = (pending > 0 ? 1 : 0) + (panfiloOpen > 0 ? 1 : 0) + (unverified ? 1 : 0) + (steps && !setupDone ? 1 : 0);

  const months = (stats?.bookings_by_month ?? []).slice(-6);
  const last = months.at(-1)?.total ?? 0;
  const before = months.at(-2)?.total ?? 0;
  const monthChange = before > 0 ? Math.round(((last - before) / before) * 100) : (last > 0 ? 100 : 0);
  const monthBars = months.map((m) => ({
    key: m.month,
    label: new Date(`${m.month}-01T00:00:00`).toLocaleDateString(locale, { month: 'short' }),
    value: m.total,
  }));
  const bookingsMonthDelta = before > 0 ? Math.round(((last - before) / before) * 100) : null;
  const ratingLabel = stats?.rating == null
    ? null
    : new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(stats.rating);
  const confirmedShare = stats && stats.bookings_total > 0
    ? (stats.bookings_approved / stats.bookings_total) * 100
    : 0;
  const funnel = [
    { key: 'followers', label: t('hubFunnelFollowers'), value: stats?.followers ?? 0, icon: Users },
    { key: 'clients', label: t('hubFunnelClients'), value: stats?.distinct_clients ?? 0, icon: Users },
    { key: 'bookings', label: t('hubFunnelBookings'), value: stats?.bookings_total ?? 0, icon: Calendar },
    { key: 'approved', label: t('hubFunnelApproved'), value: stats?.bookings_approved ?? 0, icon: CheckCircle2 },
  ] as const;
  const funnelTop = funnel[0].value || 1;
  const revenue = money?.currencyTotals ?? [];
  const main = revenue[0];

  const pctDelta = (current: number, previous: number): number => {
    if (previous <= 0) return current > 0 ? 100 : 0;
    return Math.round(((current - previous) / previous) * 100);
  };

  const postsDone = Math.min(stats?.posts_this_week ?? 0, WEEK_GOALS.posts);
  const storiesDone = Math.min(stats?.stories_this_week ?? 0, WEEK_GOALS.stories);
  const appointmentsDone = Math.min(
    stats?.appointments_this_week?.length ?? 0,
    WEEK_GOALS.appointments,
  );

  const weekGoals: Array<{ key: string; label: string; done: number; goal: number; tone: DashRingTone }> = [
    { key: 'posts', label: t('posts'), done: postsDone, goal: WEEK_GOALS.posts, tone: 'blue' },
    { key: 'stories', label: t('stories'), done: storiesDone, goal: WEEK_GOALS.stories, tone: 'purple' },
    {
      key: 'appointments',
      label: t('hubCreatorWeekBookings'),
      done: appointmentsDone,
      goal: WEEK_GOALS.appointments,
      tone: 'pink',
    },
  ];

  const periodViews = period === 'today'
    ? (stats?.views_today ?? 0)
    : period === '7d'
      ? (stats?.views_7d ?? 0)
      : (stats?.views_28d ?? 0);
  const periodFollows = period === '28d' ? (stats?.follows_28d ?? 0) : (stats?.followers ?? 0);
  const periodEngagement = period === '28d' ? (stats?.engagement_28d ?? 0) : (stats?.engagement ?? 0);
  const periodEarnings = period === 'today' ? 0 : (main?.monthTotal ?? 0);

  const viewsDelta = period === '28d' && stats
    ? pctDelta(stats.views_28d, stats.views_prev_28d)
    : period === 'today' ? null : 0;
  const followDelta = period === '28d' && stats
    ? pctDelta(stats.follows_28d, stats.follows_prev_28d)
    : period === 'today' || !stats ? null : 0;
  const engagementDelta = period === '28d' && stats
    ? pctDelta(stats.engagement_28d, stats.engagement_prev_28d)
    : period === 'today' || !stats ? null : 0;
  const earningsDelta = period === 'today' || !main || main.monthTotal <= 0 ? null : monthChange;

  const analyticsMetrics = [
    { key: 'views', label: t('hubCreatorViews'), value: stats ? number(periodViews) : null, delta: viewsDelta },
    {
      key: 'earnings',
      label: t('hubCreatorApproxEarnings'),
      value: !money || !main ? (money ? formatMoney(0, 'USD', language) : null) : formatMoney(periodEarnings, main.currency, language),
      delta: earningsDelta,
    },
    { key: 'engagement', label: t('hubCreatorEngagement'), value: stats ? number(periodEngagement) : null, delta: engagementDelta },
    { key: 'follows', label: t('hubFunnelFollowers'), value: stats ? number(periodFollows) : null, delta: followDelta },
  ];

  /** Content column beside Latest post — Views / engagement / follows (no earnings here). */
  const contentStack = [
    { key: 'views', label: t('hubCreatorViews'), value: stats ? number(stats.views) : null, delta: viewsDelta },
    { key: 'engagement', label: t('hubCreatorEngagement'), value: stats ? number(stats.engagement) : null, delta: null as number | null },
    { key: 'follows', label: t('hubFunnelFollowers'), value: stats ? number(stats.followers) : null, delta: null as number | null },
  ];

  // Community this week: unanswered comments created this week only.
  // This week's appointments live under Serviços (not Community).
  const weekCommentRows = stats?.unanswered_comment_rows ?? [];
  const weekAppointments = stats?.appointments_this_week ?? [];
  const communityRows = weekCommentRows.map((row) => ({
    key: `comment-${row.id}`,
    name: row.author_name || t('hubUnknownClient'),
    meta: row.created_at
      ? formatRelativeTime(row.created_at, language as 'pt' | 'en' | 'fr' | 'es' | 'sw')
      : t('hubCreatorNeedsReply'),
    text: row.content,
    avatar: row.author_avatar,
    onOpen: () => navigate(row.post_id ? `/post/${row.post_id}` : publicHref),
  }));
  const serviceWeekRows = weekAppointments.map((row) => ({
    key: `booking-${row.id}`,
    name: row.client_name || t('hubUnknownClient'),
    meta: formatBookingWhen(
      {
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        timeZone: row.time_zone || 'UTC',
        zoneAssumed: Boolean(row.zone_assumed),
      },
      'specialist',
      viewerTimeZone(),
      locale,
      t,
    ),
    text: row.service_title || t('hubNavSchedule'),
    avatar: row.client_avatar,
    onOpen: () => onNavigate('schedule'),
  }));

  const unanswered = stats?.unanswered_comments ?? weekCommentRows.length;
  const latest = stats?.latest_post ?? null;
  const latestPreview = hubLatestPostPreview(latest);
  const [shortToken, setShortToken] = useState<ShortPlaybackToken | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    if (!latest || latest.kind !== 'short') {
      setShortToken(undefined);
      return;
    }
    const shortId = latest.id;
    void fetchPlaybackTokens([shortId]).then((tokens) => {
      if (!cancelled) setShortToken(tokens[shortId]);
    }).catch(() => {
      if (!cancelled) setShortToken(undefined);
    });
    return () => { cancelled = true; };
  }, [latest?.id, latest?.kind]);

  const monetizeCards = [
    {
      key: 'finance',
      label: t('hubNavFinance'),
      status: main ? formatMoney(main.monthTotal, main.currency, language) : t('hubNoRevenueYet'),
      icon: Wallet,
      tone: 'good' as const,
      section: 'finance' as const,
    },
    {
      key: 'services',
      label: t('hubNavServices'),
      status: fillCopy(t('hubCreatorCriteriaMet'), {
        met: String(stepsDone),
        total: String(Math.max(stepList.length, 1)),
      }),
      icon: Package,
      tone: 'accent' as const,
      section: 'services' as const,
    },
    {
      key: 'panfilo',
      label: t('hubNavPanfilo'),
      status: panfiloOpen > 0
        ? `${panfiloOpen} ${panfiloOpen === 1 ? t('panfiloInboxPendingOne') : t('panfiloInboxPendingMany')}`
        : t('hubCreatorInviteOnly'),
      icon: Star,
      tone: 'purple' as const,
      section: 'panfilo' as const,
    },
    {
      key: 'verify',
      label: t('hubNavMyPage'),
      status: business.is_verified ? t('verified') : t('verifyOverviewPrompt'),
      icon: BadgeCheck,
      tone: 'pink' as const,
      section: 'mypage' as const,
    },
  ];

  const otherTools: Array<{
    key: string;
    label: string;
    icon: typeof Settings;
    tone: IconTone;
    waiting: number;
    onOpen: () => void;
  }> = [
    { key: 'settings', label: t('settings') || 'Settings', icon: Settings, tone: 'blue', waiting: 0, onOpen: () => navigate('/profile/edit?section=specialist') },
    { key: 'support', label: t('hubCreatorSupport'), icon: HeartHandshake, tone: 'pink', waiting: 0, onOpen: () => onNavigate('messages') },
    { key: 'education', label: t('hubCreatorEducation'), icon: BookOpen, tone: 'purple', waiting: 0, onOpen: () => navigate('/creator-education') },
    { key: 'explorer', label: t('hubCreatorExplorer'), icon: Search, tone: 'good', waiting: 0, onOpen: () => navigate('/creator-explorer') },
  ];
  for (const id of HUB_SECTIONS.filter((section) => !OTHER_EXCLUDE.has(section))) {
    const meta = HUB_SECTION_META[id];
    otherTools.push({
      key: id,
      label: t(meta.labelKey) || meta.fallback,
      icon: meta.icon as typeof Settings,
      tone: id === 'schedule' ? 'accent' : id === 'clients' ? 'blue' : 'purple',
      waiting: id === 'schedule' ? pending : id === 'clients' ? (data?.newLeads ?? 0) : 0,
      onOpen: () => onNavigate(id),
    });
  }

  const toolNeedle = toolQuery.trim().toLocaleLowerCase();
  const matchesTool = (label: string) => !toolNeedle || label.toLocaleLowerCase().includes(toolNeedle);
  const visibleMonetize = monetizeCards.filter((card) => matchesTool(card.label));
  const visibleOther = otherTools.filter((tool) => matchesTool(tool.label));

  useEffect(() => {
    const map: Record<PanelTab, HTMLElement | null> = {
      analytics: analyticsRef.current,
      content: contentRef.current,
      community: communityRef.current,
      services: servicesRef.current,
      monetize: monetizeRef.current,
    };
    map[tab]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [tab]);

  const skeleton = <span className="dash-skeleton" style={{ display: 'inline-block', height: 22, width: 64 }} />;

  const openFirstUpdate = () => {
    if (pending > 0) onNavigate('schedule');
    else if (panfiloOpen > 0) onNavigate('panfilo');
    else if (unverified) onNavigate('mypage');
    else if (steps && !setupDone) onNavigate(steps.schedule ? 'services' : 'availability');
  };

  return (
    <DashPage testId="hub-dashboard" className="dash-creator">
      <div className="dash-creator-tabs" role="tablist" aria-label={t('hubNavLabel') || 'Professional Hub sections'}>
        {PANEL_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            className="dash-creator-tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {t(item.labelKey) || item.fallback}
          </button>
        ))}
      </div>

      {overview.isError && <p role="alert" className="text-error text-sm font-semibold">{t('hubLoadError')}</p>}

      <section ref={analyticsRef} id="hub-creator-analytics" aria-labelledby="hub-creator-analytics-title" className="dash-page" style={{ gap: 14 }}>
        <div className="dash-creator-profile">
          <Avatar src={business.logo_url ?? ''} className="dash-photo" />
          <div className="dash-creator-profile-copy">
            <button type="button" className="dash-creator-profile-name" onClick={() => navigate(publicHref)}>
              {displayName}
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
            <p className="dash-creator-followers">
              {stats ? `${number(stats.followers)} ${t('hubFunnelFollowers').toLowerCase()}` : skeleton}
              {business.is_verified && (
                <span className="ml-2 inline-flex align-middle">
                  <VerifiedBadge size={13} />
                </span>
              )}
            </p>
          </div>
        </div>

        {updateCount > 0 && (
          <button type="button" className="dash-creator-banner" onClick={openFirstUpdate}>
            <span className="dash-creator-banner-icon" aria-hidden="true"><Megaphone className="h-4 w-4" /></span>
            <p className="dash-creator-banner-text">
              {fillCopy(t('hubCreatorUpdates'), { count: String(updateCount) })}
            </p>
          </button>
        )}

        {steps && !setupDone && (
          <div className="dash-card" style={{ padding: 14 }}>
            <div className="dash-card-head">
              <h2 className="dash-card-title">{t('setupChecklistTitle')}</h2>
              <span className="dash-muted-text">{stepsDone}/{stepList.length}</span>
            </div>
            <div className="flex items-center gap-4">
              <DashRing value={stepList.length > 0 ? (stepsDone / stepList.length) * 100 : 0} label={`${stepsDone}/${stepList.length}`} caption={`${stepsDone}/${stepList.length}`} tone="accent" />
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
          </div>
        )}

        <div>
          <div className="dash-creator-section-head">
            <button type="button" id="hub-creator-week-title" className="dash-creator-section-title" onClick={() => onNavigate('content')}>
              {t('hubCreatorThisWeek')}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="dash-creator-week dash-creator-ring-sm">
            {weekGoals.map((goal) => (
              <div key={goal.key} className="dash-creator-week-item">
                <DashRing
                  value={weekShare(goal.done, goal.goal)}
                  label={`${goal.label}: ${goal.done}/${goal.goal}`}
                  caption={`${goal.done}/${goal.goal}`}
                  tone={goal.tone}
                  size={88}
                  stroke={7}
                />
                <p className="dash-creator-week-label">{goal.label}</p>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="dash-creator-section-head">
            <button type="button" id="hub-creator-analytics-title" className="dash-creator-section-title" onClick={() => onNavigate('analytics')}>
              {t('hubNavAnalytics')}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="dash-creator-periods" role="group" aria-label={t('hubCreatorPeriodLabel')}>
            {PERIODS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="dash-creator-period"
                aria-pressed={period === item.id}
                onClick={() => setPeriod(item.id)}
              >
                {t(item.labelKey) || item.fallback}
              </button>
            ))}
          </div>
          <div className="dash-creator-metrics" style={{ marginTop: 12 }}>
            {analyticsMetrics.map((metric) => (
              <div key={metric.key} className="dash-creator-metric">
                <p className="dash-creator-metric-label">{metric.label}</p>
                {metric.value === null ? skeleton : <p className="dash-creator-metric-value">{metric.value}</p>}
                <span className={`${deltaClass(metric.delta)} dash-creator-metric-delta`}>{formatDelta(metric.delta)}</span>
              </div>
            ))}
          </div>

          {/* Análises tools that were only on the dedicated page — Pending, Marcações/mês, Avaliação.
              Views / Interação / Companheiros already live in the period metrics above: do not repeat them. */}
          <div className="dash-creator-analytics-extra">
            <div className={`dash-creator-metric dash-creator-metric--pending${stats && stats.bookings_pending > 0 ? ' is-accent' : ''}`}>
              <p className="dash-creator-metric-label">{t('bookingStatusPending')}</p>
              {stats ? (
                <p className="dash-creator-metric-value">{number(stats.bookings_pending)}</p>
              ) : skeleton}
            </div>

            <div className="dash-card dash-creator-analytics-card">
              <div className="dash-card-head">
                <h3 className="dash-card-title">{t('hubBookingsByMonth')}</h3>
                {bookingsMonthDelta === null ? null : (
                  <span
                    className={`dash-delta ${bookingsMonthDelta > 0 ? 'dash-delta--up' : bookingsMonthDelta < 0 ? 'dash-delta--down' : 'dash-delta--flat'}`}
                    title={t('hubDashVsPreviousMonth')}
                  >
                    {bookingsMonthDelta > 0 ? '+' : ''}{bookingsMonthDelta}%
                  </span>
                )}
              </div>
              {analytics.isPending ? (
                <div className="dash-skeleton" style={{ height: 140 }} />
              ) : monthBars.length === 0 || monthBars.every((bar) => bar.value === 0) ? (
                <p className="dash-empty">{t('hubNoBookingsYet')}</p>
              ) : (
                <DashBars data={monthBars} label={t('hubBookingsByMonth')} format={number} />
              )}
            </div>

            <div className="dash-card dash-creator-analytics-card">
              <div className="dash-card-head">
                <h3 className="dash-card-title">{t('hubRating')}</h3>
              </div>
              {analytics.isPending ? (
                skeleton
              ) : (
                <>
                  <p className="dash-figure">{ratingLabel ?? '—'}</p>
                  <DashMeter value={stats?.rating ?? 0} max={5} label={t('hubRating')} />
                  <p className="dash-card-desc dash-muted-text">
                    {stats?.reviews_count ?? 0}{' '}
                    {t('hubReviews')}
                  </p>
                </>
              )}
            </div>

            {/* Before Última publicação: confirm-rate + funnel (not repeated elsewhere on home). */}
            <div className="dash-card dash-creator-analytics-card">
              <div className="dash-card-head">
                <div className="dash-min0">
                  <h3 className="dash-card-title">{t('hubDashConfirmRate')}</h3>
                  {stats ? (
                    <p className="dash-card-desc dash-muted-text">
                      {number(stats.bookings_approved)} / {number(stats.bookings_total)}
                    </p>
                  ) : null}
                </div>
              </div>
              {analytics.isPending || !stats ? (
                <div className="dash-skeleton" style={{ height: 80 }} />
              ) : (
                <div className="flex items-center gap-4">
                  <DashRing value={confirmedShare} label={`${Math.round(confirmedShare)}%`} />
                  <ul className="dash-rows min-w-0 flex-1">
                    <li className="dash-row">
                      <span className="dash-row-main dash-row-title">{t('hubFunnelApproved')}</span>
                      <span className="dash-chip dash-chip--good">{number(stats.bookings_approved)}</span>
                    </li>
                    <li className="dash-row">
                      <span className="dash-row-main dash-row-title">{t('bookingStatusPending')}</span>
                      <span className="dash-chip dash-chip--accent">{number(stats.bookings_pending)}</span>
                    </li>
                  </ul>
                </div>
              )}
            </div>

            <div className="dash-card dash-creator-analytics-card">
              <div className="dash-card-head">
                <h3 className="dash-card-title">{t('hubFunnel')}</h3>
              </div>
              {analytics.isPending ? (
                <div className="dash-skeleton" style={{ height: 160 }} />
              ) : (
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
            </div>
          </div>
        </div>
      </section>

      <section ref={contentRef} id="hub-creator-content" aria-labelledby="hub-creator-content-title" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <button type="button" id="hub-creator-content-title" className="dash-creator-section-title" onClick={() => onNavigate('content')}>
            {t('hubNavContent')}
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <p className="dash-creator-section-desc">{t('hubCreatorLatestPost')}</p>
        </div>
        <div className="dash-creator-content">
          {/* Compact latest preview (screenshot size) + stacked metric cards with numbers. No action buttons. */}
          <button
            type="button"
            className={`dash-creator-latest${latestPreview?.kind === 'short' ? ' dash-creator-latest--short' : ' dash-creator-latest--post'}`}
            onClick={() => {
              if (!latest?.id) {
                navigate(`${publicHref}?tab=posts`);
                return;
              }
              navigate(latest.kind === 'short' ? `/shorts/${latest.id}` : `/post/${latest.id}`);
            }}
          >
            <HubLatestPostFace
              latest={latest}
              shortToken={shortToken}
              emptyLabel={t('hubCreatorNoPostsYet')}
            />
            <div className="dash-creator-latest-foot">
              <Globe2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {latest?.created_at
                  ? new Date(latest.created_at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
                  : t('hubOpenMyPage')}
              </span>
            </div>
          </button>
          <div className="dash-creator-stack">
            {contentStack.map((item) => (
              <div key={item.key} className="dash-creator-stack-card">
                <p className="dash-creator-metric-label">{item.label}</p>
                {item.value === null ? (
                  skeleton
                ) : (
                  <p className="dash-creator-metric-value">
                    {item.value}
                    {item.delta !== null && item.delta !== undefined ? (
                      <span className={`${deltaClass(item.delta)} dash-creator-metric-delta`}>{formatDelta(item.delta)}</span>
                    ) : null}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section ref={communityRef} id="hub-creator-community" aria-labelledby="hub-creator-community-title" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <button type="button" id="hub-creator-community-title" className="dash-creator-section-title" onClick={() => onNavigate('messages')}>
            {t('hubCreatorCommunity')}
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <p className="dash-creator-section-desc">
            {fillCopy(t('hubCreatorUnansweredThisWeek'), { count: String(unanswered) })}
          </p>
        </div>
        {loading ? (
          <div className="dash-skeleton" style={{ height: 96 }} />
        ) : communityRows.length === 0 ? (
          <p className="dash-empty"><MessageSquare className="mr-2 inline h-4 w-4" aria-hidden="true" />{t('hubCreatorCommunityEmpty')}</p>
        ) : (
          <div className="dash-creator-community">
            {communityRows.map((row) => (
              <button key={row.key} type="button" className="dash-creator-community-row" onClick={row.onOpen}>
                {row.avatar !== undefined
                  ? <Avatar src={row.avatar ?? ''} className="dash-photo" />
                  : <span className="dash-avatar" style={{ background: 'var(--dash-blue)' }} aria-hidden="true"><MessageSquare className="h-4 w-4" /></span>}
                <span className="dash-creator-community-main">
                  <p className="dash-creator-community-name">
                    {row.name}
                    <span className="dash-creator-community-meta"> · {row.meta}</span>
                  </p>
                  <p className="dash-creator-community-text">{row.text}</p>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section ref={servicesRef} id="hub-creator-services" aria-labelledby="hub-creator-services-title" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <button type="button" id="hub-creator-services-title" className="dash-creator-section-title" onClick={() => onNavigate('services')}>
            {t('hubNavServices')}
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <p className="dash-creator-section-desc">
            {fillCopy(t('hubCreatorAppointmentsThisWeek'), { count: String(serviceWeekRows.length) })}
          </p>
        </div>
        {loading ? (
          <div className="dash-skeleton" style={{ height: 96 }} />
        ) : serviceWeekRows.length === 0 ? (
          <p className="dash-empty"><Package className="mr-2 inline h-4 w-4" aria-hidden="true" />{t('hubCreatorServicesWeekEmpty')}</p>
        ) : (
          <div className="dash-creator-community">
            {serviceWeekRows.map((row) => (
              <button key={row.key} type="button" className="dash-creator-community-row" onClick={row.onOpen}>
                {row.avatar !== undefined
                  ? <Avatar src={row.avatar ?? ''} className="dash-photo" />
                  : <span className="dash-avatar" style={{ background: 'var(--dash-accent)' }} aria-hidden="true"><Package className="h-4 w-4" /></span>}
                <span className="dash-creator-community-main">
                  <p className="dash-creator-community-name">
                    {row.name}
                    <span className="dash-creator-community-meta"> · {row.meta}</span>
                  </p>
                  <p className="dash-creator-community-text">{row.text}</p>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section ref={monetizeRef} id="hub-creator-monetize" aria-labelledby="hub-creator-monetize-title" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <button type="button" id="hub-creator-monetize-title" className="dash-creator-section-title" onClick={() => onNavigate('finance')}>
          {t('hubCreatorMonetize')}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="dash-creator-rail">
          {visibleMonetize.map((card) => {
            const Icon = card.icon;
            return (
              <button key={card.key} type="button" className="dash-creator-rail-card" onClick={() => onNavigate(card.section)}>
                <span className={toneIconClass('dash-creator-rail-icon', card.tone)} aria-hidden="true">
                  <Icon className="h-4 w-4" />
                </span>
                <span>
                  <p className="dash-creator-rail-label">{card.label}</p>
                  <p className="dash-creator-rail-status">{card.status}</p>
                </span>
              </button>
            );
          })}
        </div>

        <div>
          <h2 className="dash-creator-section-title" style={{ cursor: 'default' }}>{t('hubCreatorOther')}</h2>
          <nav aria-label={t('hubNavLabel') || 'Professional Hub sections'} className="dash-creator-other" style={{ marginTop: 10 }}>
            {visibleOther.map((tool) => {
              const Icon = tool.icon;
              return (
                <button key={tool.key} type="button" className="dash-creator-other-card" onClick={tool.onOpen}>
                  <span className={toneIconClass('dash-creator-other-icon', tool.tone)} aria-hidden="true">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="dash-creator-other-label">
                    {tool.label}
                    {tool.waiting > 0 ? tool.waiting : ''}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </section>
    </DashPage>
  );
}

export default OverviewSection;
