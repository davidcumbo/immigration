import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fillCopy } from '../lib/bookingTime';
import { changePercent, fetchAdminDashboardOverview, type AdminDashboardOverview } from '../lib/adminDashboard';
import {
  DashAvatar, DashBars, DashCard, DashCluster, DashFigure, DashGreeting, DashGrid, DashMeter, DashPage, DashRing, DashSkeleton, DashTabs, dayPart,
} from '../dashboard/DashKit';
import { CardPaymentsAttention } from './AdminCardPayments';
import { AdminLanguagesPanel } from './AdminLanguagesPanel';

/**
 * The staff console's admin dashboard ("Geral"), after the reference video the owner chose
 * (2026-10-24): the members, the work queues waiting for someone (orange: the first of them),
 * growth by month, the largest communities, the most active authors, the business pages and the
 * share of tourism posts. One aggregate read (admin_dashboard_overview); nothing is counted here.
 */

export type AdminDashboardTab = 'users' | 'businesses' | 'postapprovals' | 'reports' | 'activations' | 'verifications';

const QUEUES = [
  { key: 'approvals', label: 'tabApprovals', tab: 'postapprovals' },
  { key: 'reports', label: 'tabReports', tab: 'reports' },
  { key: 'activations', label: 'tabActivations', tab: 'activations' },
  { key: 'verifications', label: 'tabVerifications', tab: 'verifications' },
] as const;

const SERIES = [
  { key: 'users', label: 'adminDashSignups', recent: 'adminDashNewSignups' },
  { key: 'posts', label: 'postsLabel', recent: 'adminDashNewPosts' },
  { key: 'bookings', label: 'adminDashBookings', recent: 'adminDashNewBookings' },
] as const;
type Series = typeof SERIES[number]['key'];

const GREETING = { morning: 'dashGreetingMorning', afternoon: 'dashGreetingAfternoon', evening: 'dashGreetingEvening' } as const;

/** One small card of the 2 × 2 block: a work queue (it opens its tab) or a 30-day count. */
interface Figure { key: string; label: string; value: number; tab?: AdminDashboardTab }

export const AdminOverview: React.FC<{ onOpenTab: (tab: AdminDashboardTab) => void }> = ({ onOpenTab }) => {
  const { t, language } = useLanguage();
  const { user, profile } = useAuth();
  const [series, setSeries] = useState<Series>('users');
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.admin.overview(user?.id),
    queryFn: fetchAdminDashboardOverview,
    enabled: Boolean(user),
  });
  const data: AdminDashboardOverview | undefined = query.data;

  if (query.isError && !data) {
    return (
      <div className="dash dash-page" data-motion="off">
        <p className="text-error text-sm font-semibold" role="alert">{t('adminDashLoadError')}</p>
        <div><button type="button" className="dash-btn" onClick={() => void query.refetch()}>{t('tryAgain')}</button></div>
      </div>
    );
  }
  if (!data) {
    return <DashSkeleton blocks={[{ span: 4, height: 300 }, { span: 4, height: 300 }, { span: 4, height: 300 }, { span: 6, height: 260 }, { span: 6, height: 260 }]} />;
  }

  const number = (value: number) => new Intl.NumberFormat(language).format(Math.round(value));
  const firstName = (profile?.full_name ?? '').trim().split(/\s+/)[0] || 'Admin';
  const change = changePercent(data.last30Days.users, data.previous30Days.users);
  const month = (key: string) => new Intl.DateTimeFormat(language, { month: 'short', timeZone: 'UTC' }).format(new Date(`${key}-01T00:00:00Z`));

  // Every queue this person may open first (the orange card is the first of them), then the
  // last 30 days when there is room left.
  const figures: Figure[] = [
    ...QUEUES.flatMap(({ key, label, tab }) => {
      const value = data.attention[key];
      return value === null ? [] : [{ key, label: t(label), value, tab }];
    }),
    ...SERIES.map(({ key, recent }) => ({ key: `recent-${key}`, label: t(recent), value: data.last30Days[key] })),
  ].slice(0, 4);

  const chart = SERIES.find((item) => item.key === series) ?? SERIES[0];
  const groupMax = Math.max(0, ...data.topGroups.map((group) => group.members));
  const statuses = Object.entries(data.businessStatus).sort(([, a], [, b]) => b - a);
  const businesses = statuses.reduce((total, [, n]) => total + n, 0);
  const tourismShare = data.totals.posts > 0 ? (data.totals.tourismPosts / data.totals.posts) * 100 : 0;
  let order = 0;
  const next = () => order++;

  return (
    <DashPage testId="admin-overview">
      <DashGreeting text={fillCopy(t(GREETING[dayPart()]), { name: firstName })} subtitle={t('adminGeralDesc')} />
      <DashGrid>
        {/* The admin never sees StaffHome, so the red card-payment counts are mounted where the admin lands. */}
        <CardPaymentsAttention href="/?tab=credits" />

        <DashCard span={4} index={next()} lift title={t('usersPlural')}
          description={fillCopy(t('dashLast30'), { count: number(data.last30Days.users) })}
          action={change === null ? undefined : (
            <span className={`dash-delta ${change > 0 ? 'dash-delta--up' : change < 0 ? 'dash-delta--down' : 'dash-delta--flat'}`} title={t('dashVsPrevious30')}>
              {change > 0 ? '+' : ''}{change}%
            </span>
          )}>
          <DashFigure value={data.totals.users} format={number} />
          <div className="dash-actions">
            <button type="button" className="dash-btn dash-btn--ink" onClick={() => onOpenTab('users')}>{t('tabUsers')}</button>
            <button type="button" className="dash-btn" onClick={() => onOpenTab('businesses')}>{t('tabBusinesses')}</button>
          </div>
          <div className="dash-tiles">
            {[
              { key: 'posts', label: t('postsLabel'), value: data.totals.posts },
              { key: 'businesses', label: t('catBusiness'), value: data.totals.businesses },
              { key: 'services', label: t('servicesLabel'), value: data.totals.services },
              { key: 'groups', label: t('groups'), value: data.totals.groups },
            ].map((tile) => (
              <div key={tile.key} className="dash-tile">
                <span className="dash-tile-label">{tile.label}</span>
                <span className="dash-figure dash-figure--sm">{number(tile.value)}</span>
              </div>
            ))}
          </div>
        </DashCard>

        <DashCluster span={4}>
          {figures.map((figure, index) => (
            <DashCard key={figure.key} index={next()} lift tone={index === 0 ? 'accent' : 'default'} title={figure.label}
              action={figure.tab && (
                <button type="button" className="dash-icon-btn" aria-label={fillCopy(t('dashOpen'), { name: figure.label })}
                  onClick={() => figure.tab && onOpenTab(figure.tab)}>
                  <ArrowUpRight size={16} aria-hidden="true" />
                </button>
              )}>
              <DashFigure value={figure.value} format={number} small />
            </DashCard>
          ))}
        </DashCluster>

        <DashCard span={4} index={next()} title={t('adminDashGrowth')}>
          <DashTabs label={t('adminDashGrowth')} role="tablist">
            {SERIES.map((item) => (
              <button key={item.key} type="button" role="tab" className="dash-tab" aria-selected={item.key === series} onClick={() => setSeries(item.key)}>
                {t(item.label)}
              </button>
            ))}
          </DashTabs>
          <DashBars key={chart.key} label={t(chart.label)} format={number}
            data={data.months.map((row) => ({ key: row.month, label: month(row.month), value: row[chart.key] }))} />
        </DashCard>

        <DashCard span={6} index={next()} title={t('engagementByCommunity')}>
          {data.topGroups.length === 0 ? <p className="dash-empty">{t('adminDashNoData')}</p> : (
            <ul className="dash-rows">
              {data.topGroups.map((group) => (
                <li key={group.id} className="dash-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                  <span className="flex items-center justify-between gap-3">
                    <span className="dash-row-title">{group.name ?? '—'}</span>
                    <span className="dash-row-value">{fillCopy(t('adminDashMembersCount'), { count: number(group.members) })}</span>
                  </span>
                  <DashMeter value={group.members} max={groupMax} label={group.name ?? ''} />
                </li>
              ))}
            </ul>
          )}
        </DashCard>

        <DashCard span={6} index={next()} title={t('mostActiveProfiles')} description={t('adminDashLast30Short')}>
          {data.topAuthors.length === 0 ? <p className="dash-empty">{t('adminDashNoData')}</p> : (
            <ul className="dash-rows">
              {data.topAuthors.map((author) => (
                <li key={author.id} className="dash-row">
                  <DashAvatar name={author.name ?? '?'} />
                  <span className="dash-row-main"><span className="dash-row-title">{author.name ?? '—'}</span></span>
                  <span className="dash-row-value">{fillCopy(t('adminDashPostsCount'), { count: number(author.posts) })}</span>
                </li>
              ))}
            </ul>
          )}
        </DashCard>

        <DashCard span={8} index={next()} title={t('businessStatus')}
          action={<button type="button" className="dash-btn" onClick={() => onOpenTab('businesses')}>{t('seeAll')}</button>}>
          {statuses.length === 0 ? <p className="dash-empty">{t('adminDashNoData')}</p> : (
            <ul className="dash-rows">
              {statuses.map(([status, n]) => (
                <li key={status} className="dash-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                  <span className="flex items-center justify-between gap-3">
                    <span className="dash-row-title">{t(status) || status}</span>
                    <span className="dash-row-value">{number(n)}</span>
                  </span>
                  <DashMeter value={n} max={businesses} label={t(status) || status} />
                </li>
              ))}
            </ul>
          )}
        </DashCard>

        <DashCard span={4} index={next()} title={t('tourismIncidence')} description={t('tourismFocusedPosts')}>
          <div className="flex items-center gap-4">
            <DashRing value={tourismShare} label={fillCopy(t('adminDashOfPosts'), { count: number(data.totals.tourismPosts), total: number(data.totals.posts) })} size={92} stroke={10} />
            <p className="dash-card-desc">{fillCopy(t('adminDashOfPosts'), { count: number(data.totals.tourismPosts), total: number(data.totals.posts) })}</p>
          </div>
        </DashCard>

        <AdminLanguagesPanel index={next()} />
      </DashGrid>
    </DashPage>
  );
};
