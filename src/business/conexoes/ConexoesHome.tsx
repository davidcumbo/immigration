import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Briefcase, CalendarClock, CheckCircle2, ChevronRight, Compass, Link2,
  Megaphone, Plus, Users,
} from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { useBusinessT } from '../i18n';
import { Avatar, ErrorNote } from '../ui';
import { countryName, formatCount, formatDate } from '../format';
import {
  DashAvatar, DashBars, DashMeter, DashPage, DashRing, DashSkeleton,
  type DashRingTone,
} from '../../dashboard/DashKit';
import { RELOCATION_STAGES, type RelocationCaseRow, type RelocationSummary } from '../relocation/types';
import { money } from '../relocation/shared';
import type { ApplicationRow } from '../talent/types';
import { RelocationHome } from '../relocation/RelocationHome';
import { HiredConnections } from './HiredConnections';
import { ComingSoon } from '../pages/ComingSoon';

type PanelTab = 'overview' | 'links' | 'hired' | 'tools';
type Period = '28d' | '7d' | 'today';

const TAB_META: Record<PanelTab, { labelKey: string; fallback: string }> = {
  overview: { labelKey: 'conexoes.tab.overview', fallback: 'Overview' },
  links: { labelKey: 'conexoes.tab.links', fallback: 'Travel links' },
  hired: { labelKey: 'conexoes.tab.hired', fallback: 'Hired' },
  tools: { labelKey: 'conexoes.shortcuts', fallback: 'Shortcuts' },
};

const PERIODS: ReadonlyArray<{ id: Period; labelKey: string; fallback: string }> = [
  { id: '28d', labelKey: 'conexoes.period.28d', fallback: '28 days' },
  { id: '7d', labelKey: 'conexoes.period.7d', fallback: '7 days' },
  { id: 'today', labelKey: 'conexoes.period.today', fallback: 'Today' },
];

function share(done: number, goal: number): number {
  if (goal <= 0) return done > 0 ? 100 : 0;
  return Math.min(100, Math.max(0, (done / goal) * 100));
}

function periodStart(period: Period, at: Date = new Date()): Date {
  const start = new Date(at);
  if (period === 'today') {
    start.setHours(0, 0, 0, 0);
    return start;
  }
  start.setDate(start.getDate() - (period === '7d' ? 7 : 28));
  return start;
}

function previousWindow(period: Period, at: Date = new Date()): { start: Date; end: Date } {
  const end = periodStart(period, at);
  const start = new Date(end);
  if (period === 'today') {
    start.setDate(start.getDate() - 1);
    return { start, end };
  }
  start.setDate(start.getDate() - (period === '7d' ? 7 : 28));
  return { start, end };
}

function inRange(iso: string | null | undefined, start: Date, endExclusive?: Date): boolean {
  if (!iso) return false;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return false;
  if (time < start.getTime()) return false;
  if (endExclusive && time >= endExclusive.getTime()) return false;
  return true;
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

function pctDelta(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * Conexões — same Creator Dashboard organisation as the specialist panel:
 * pill tabs scroll to always-mounted sections (analytics, lists, shortcuts / other).
 * Colours and words use `.dash` tokens so Escuro / Claro / Pink / mono stay readable.
 */
export function ConexoesHome() {
  const { organization, can, bootstrap } = useBusiness();
  const { t } = useBusinessT();
  const navigate = useNavigate();
  const isStaff = Boolean(bootstrap?.access.is_staff);
  const relocationOpen = bootstrap?.flags['business.relocation.enabled'] === true || isStaff;
  const talentOpen = bootstrap?.flags['business.talent.enabled'] === true || isStaff;
  const showLinks = relocationOpen && can('relocation.read');
  const showHired = talentOpen && can('talent.read');
  const manageLinks = showLinks && can('relocation.manage');

  const tabs = useMemo(() => {
    const list: PanelTab[] = ['overview'];
    if (showLinks) list.push('links');
    if (showHired) list.push('hired');
    list.push('tools');
    return list;
  }, [showLinks, showHired]);

  const [tab, setTab] = useState<PanelTab>('overview');
  const [period, setPeriod] = useState<Period>('28d');
  const active = tabs.includes(tab) ? tab : 'overview';

  const orgArgs = organization ? { p_org_id: organization.id } : null;
  const summary = useRpc<RelocationSummary>(
    'business_relocation_summary',
    showLinks ? orgArgs : null,
  );
  const cases = useRpc<RelocationCaseRow[]>(
    'business_relocation_list_cases',
    showLinks ? orgArgs : null,
  );
  const hired = useRpc<ApplicationRow[]>(
    'business_talent_list_applications',
    showHired && organization ? { p_org_id: organization.id, p_stage: 'HIRED' } : null,
  );

  const overviewRef = useRef<HTMLElement>(null);
  const linksRef = useRef<HTMLElement>(null);
  const hiredRef = useRef<HTMLElement>(null);
  const toolsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const map: Record<PanelTab, HTMLElement | null> = {
      overview: overviewRef.current,
      links: linksRef.current,
      hired: hiredRef.current,
      tools: toolsRef.current,
    };
    map[active]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [active]);

  if (!showLinks && !showHired) {
    return <ComingSoon product="conexoes" />;
  }

  const stats = summary.data;
  const caseRows = cases.data ?? [];
  const hiredRows = hired.data ?? [];
  const open = stats?.cases.open ?? 0;
  const onHold = stats?.cases.on_hold ?? 0;
  const closed = stats?.cases.closed ?? 0;
  const linked = stats?.linked ?? 0;
  const invited = stats?.invited ?? 0;
  const openTasks = stats?.open_tasks ?? 0;
  const overdue = stats?.overdue_tasks ?? 0;
  const onTrackTasks = Math.max(0, openTasks - overdue);

  const linkNone = caseRows.filter((row) => row.link_status === 'none' || row.link_status === 'revoked').length;
  const linkDeclined = caseRows.filter((row) => row.link_status === 'declined').length;
  const needLink = caseRows.filter(
    (row) => row.status !== 'closed' && (row.link_status === 'none' || row.link_status === 'declined' || row.link_status === 'revoked'),
  );
  const pipeline = linked + invited + needLink.length;
  const linkedUserIds = new Set(
    caseRows
      .filter((row) => row.employee?.id && (row.link_status === 'invited' || row.link_status === 'linked'))
      .map((row) => row.employee!.id),
  );
  const hiredWithInvite = hiredRows.filter((row) => {
    const id = row.applicant_id ?? row.candidate.id;
    return id ? linkedUserIds.has(id) : false;
  }).length;

  const loadingOverview =
    (showLinks && (summary.loading || (!summary.data && !summary.error)))
    || (showHired && (hired.loading || (!hired.data && !hired.error)));

  const stageBars = RELOCATION_STAGES.map((stage) => ({
    key: stage,
    label: t(`relocation.stage.${stage}`),
    value: stats?.stages[stage] ?? 0,
  }));
  const hasStages = stageBars.some((bar) => bar.value > 0);

  const funnel = [
    { key: 'need', label: t('conexoes.funnel.need'), value: needLink.length, icon: Compass },
    { key: 'invited', label: t('conexoes.funnel.invited'), value: invited, icon: Megaphone },
    { key: 'linked', label: t('conexoes.funnel.linked'), value: linked, icon: Link2 },
    { key: 'declined', label: t('conexoes.funnel.declined'), value: linkDeclined + linkNone, icon: Users },
  ];
  const funnelTop = Math.max(1, ...funnel.map((step) => step.value));

  const weekGoals: Array<{ key: string; label: string; done: number; goal: number; tone: DashRingTone }> = [];
  if (showLinks) {
    weekGoals.push(
      { key: 'linked', label: t('conexoes.ring.linked'), done: linked, goal: Math.max(pipeline, 1), tone: 'blue' },
      { key: 'tasks', label: t('conexoes.ring.tasks'), done: onTrackTasks, goal: Math.max(openTasks, 1), tone: overdue > 0 ? 'pink' : 'good' },
    );
  }
  if (showHired) {
    weekGoals.push({
      key: 'hired',
      label: t('conexoes.ring.hired'),
      done: hiredWithInvite,
      goal: Math.max(hiredRows.length, 1),
      tone: 'purple',
    });
  }
  if (weekGoals.length < 3 && showLinks) {
    weekGoals.push({
      key: 'open',
      label: t('conexoes.ring.open'),
      done: open,
      goal: Math.max(open + onHold + closed, 1),
      tone: 'accent',
    });
  }

  const now = new Date();
  const windowStart = periodStart(period, now);
  const prev = previousWindow(period, now);
  const casesInPeriod = caseRows.filter((row) => inRange(row.created_at, windowStart));
  const casesPrev = caseRows.filter((row) => inRange(row.created_at, prev.start, prev.end));
  const sharingPeriod = caseRows.filter((row) => row.link_status === 'linked' && inRange(row.updated_at, windowStart)).length;
  const sharingPrev = caseRows.filter((row) => row.link_status === 'linked' && inRange(row.updated_at, prev.start, prev.end)).length;
  const waitingPeriod = caseRows.filter((row) => row.link_status === 'invited' && inRange(row.updated_at, windowStart)).length;
  const waitingPrev = caseRows.filter((row) => row.link_status === 'invited' && inRange(row.updated_at, prev.start, prev.end)).length;
  const hiredPeriod = hiredRows.filter((row) => inRange(row.stage_changed_at || row.created_at, windowStart)).length;
  const hiredPrev = hiredRows.filter((row) => inRange(row.stage_changed_at || row.created_at, prev.start, prev.end)).length;

  const metrics: Array<{ key: string; label: string; value: number | null; delta: number | null }> = [];
  if (showLinks) {
    metrics.push(
      {
        key: 'new',
        label: t('conexoes.metric.newCases'),
        value: loadingOverview ? null : casesInPeriod.length,
        delta: loadingOverview ? null : pctDelta(casesInPeriod.length, casesPrev.length),
      },
      {
        key: 'sharingPeriod',
        label: t('conexoes.metric.linked'),
        value: loadingOverview ? null : sharingPeriod,
        delta: loadingOverview ? null : pctDelta(sharingPeriod, sharingPrev),
      },
      {
        key: 'waitingPeriod',
        label: t('conexoes.metric.invited'),
        value: loadingOverview ? null : waitingPeriod,
        delta: loadingOverview ? null : pctDelta(waitingPeriod, waitingPrev),
      },
    );
  }
  if (showHired) {
    metrics.push({
      key: 'hiredPeriod',
      label: t('conexoes.metric.hired'),
      value: loadingOverview ? null : hiredPeriod,
      delta: loadingOverview ? null : pctDelta(hiredPeriod, hiredPrev),
    });
  }
  if (showLinks && metrics.length < 4) {
    metrics.push({
      key: 'open',
      label: t('conexoes.metric.open'),
      value: loadingOverview ? null : open,
      delta: null,
    });
  }
  if (showLinks && overdue > 0 && metrics.length < 6) {
    metrics.push({
      key: 'overdue',
      label: t('conexoes.metric.overdue'),
      value: loadingOverview ? null : overdue,
      delta: null,
    });
  }

  const bannerCount = (showLinks ? needLink.length + overdue : 0) + (showHired ? Math.max(0, hiredRows.length - hiredWithInvite) : 0);
  const skeleton = <span className="dash-skeleton" style={{ display: 'inline-block', height: 22, width: 64 }} />;

  const shortcuts = [
    showLinks && manageLinks
      ? { key: 'new', label: t('relocation.newCase'), status: t('conexoes.shortcut.newBody'), icon: Plus, tone: 'accent' as const, onOpen: () => setTab('links') }
      : null,
    showLinks
      ? { key: 'links', label: t('conexoes.tab.links'), status: t('conexoes.shortcut.linksBody', { count: formatCount(caseRows.length) }), icon: Link2, tone: 'blue' as const, onOpen: () => setTab('links') }
      : null,
    showHired
      ? { key: 'hired', label: t('conexoes.tab.hired'), status: t('conexoes.shortcut.hiredBody', { count: formatCount(hiredRows.length) }), icon: Users, tone: 'purple' as const, onOpen: () => setTab('hired') }
      : null,
    showHired
      ? { key: 'jobs', label: t('nav.jobs'), status: t('conexoes.shortcut.jobsBody'), icon: Briefcase, tone: 'good' as const, onOpen: () => navigate('/jobs') }
      : null,
  ].filter(Boolean) as Array<{
    key: string;
    label: string;
    status: string;
    icon: typeof Plus;
    tone: 'accent' | 'blue' | 'purple' | 'good';
    onOpen: () => void;
  }>;

  const otherTools = [
    showLinks ? { key: 'links', label: t('conexoes.tab.links'), icon: Link2, tone: 'blue' as const, onOpen: () => setTab('links') } : null,
    showHired ? { key: 'hired', label: t('conexoes.tab.hired'), icon: Users, tone: 'purple' as const, onOpen: () => setTab('hired') } : null,
    showHired ? { key: 'jobs', label: t('nav.jobs'), icon: Briefcase, tone: 'good' as const, onOpen: () => navigate('/jobs') } : null,
    { key: 'education', label: t('nav.education'), icon: Compass, tone: 'accent' as const, onOpen: () => navigate('/formacao') },
  ].filter(Boolean) as Array<{
    key: string;
    label: string;
    icon: typeof Link2;
    tone: 'accent' | 'blue' | 'purple' | 'good';
    onOpen: () => void;
  }>;

  return (
    <DashPage testId="business-conexoes" className="dash-creator">
      <div className="dash-creator-tabs" role="tablist" aria-label={t('conexoes.sections')}>
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            className="dash-creator-tab"
            aria-selected={active === id}
            onClick={() => setTab(id)}
          >
            {t(TAB_META[id].labelKey) || TAB_META[id].fallback}
          </button>
        ))}
      </div>

      {(summary.error || hired.error) && (
        <ErrorNote
          message={summary.error ?? hired.error}
          onRetry={() => { summary.reload(); cases.reload(); hired.reload(); }}
        />
      )}

      <section
        ref={overviewRef}
        id="conexoes-overview"
        aria-labelledby="conexoes-analytics-title"
        className="dash-page"
        style={{ gap: 14 }}
        data-testid="conexoes-overview"
      >
        <div className="dash-creator-profile">
          <DashAvatar name={organization?.name ?? t('conexoes.title')} />
          <div className="dash-creator-profile-copy">
            <button
              type="button"
              className="dash-creator-profile-name"
              onClick={() => navigate('/organization')}
            >
              <span>{organization?.name ?? t('conexoes.title')}</span>
              {organization?.verification_status === 'VERIFIED' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--dash-blue)' }} aria-hidden="true" />
              ) : null}
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
            <p className="dash-creator-rating">
              <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{formatCount(caseRows.length + hiredRows.length)}</span>
              <span className="dash-creator-rating-sep" aria-hidden="true">·</span>
              <span>{t('conexoes.lead')}</span>
            </p>
          </div>
        </div>

        {bannerCount > 0 && (
          <button
            type="button"
            className="dash-creator-banner"
            onClick={() => setTab(showLinks && (needLink.length > 0 || overdue > 0) ? 'links' : 'hired')}
          >
            <span className="dash-creator-banner-icon" aria-hidden="true"><Megaphone className="h-4 w-4" /></span>
            <p className="dash-creator-banner-text">
              {t('conexoes.banner.attention', { count: formatCount(bannerCount) })}
            </p>
          </button>
        )}

        {loadingOverview ? (
          <DashSkeleton blocks={[{ span: 12, height: 120 }, { span: 12, height: 160 }, { span: 12, height: 220 }] as const} />
        ) : (
          <>
            <div>
              <div className="dash-creator-section-head">
                <button
                  type="button"
                  id="conexoes-health-title"
                  className="dash-creator-section-title"
                  onClick={() => setTab(showLinks ? 'links' : 'hired')}
                >
                  {t('conexoes.health')}
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="dash-creator-week dash-creator-ring-sm">
                {weekGoals.slice(0, 3).map((goal) => (
                  <div key={goal.key} className="dash-creator-week-item">
                    <DashRing
                      value={share(goal.done, goal.goal)}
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
                <h2 id="conexoes-analytics-title" className="dash-creator-section-title" style={{ cursor: 'default' }}>
                  {t('conexoes.analytics')}
                </h2>
              </div>
              <div className="dash-creator-periods" role="group" aria-label={t('conexoes.periodLabel')}>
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
                {metrics.slice(0, 6).map((metric) => (
                  <div key={metric.key} className="dash-creator-metric">
                    <p className="dash-creator-metric-label">{metric.label}</p>
                    {metric.value === null ? skeleton : (
                      <p className="dash-creator-metric-value">{formatCount(metric.value)}</p>
                    )}
                    {metric.delta === null ? null : (
                      <span className={`${deltaClass(metric.delta)} dash-creator-metric-delta`}>{formatDelta(metric.delta)}</span>
                    )}
                  </div>
                ))}
              </div>

              <div className="dash-creator-analytics-extra">
                {showLinks && (
                  <div className="dash-card dash-creator-analytics-card">
                    <div className="dash-card-head">
                      <h3 className="dash-card-title">{t('conexoes.chartStages')}</h3>
                    </div>
                    {hasStages
                      ? <DashBars data={stageBars} label={t('conexoes.chartStages')} format={formatCount} />
                      : <p className="dash-empty">{t('conexoes.chartStagesEmpty')}</p>}
                  </div>
                )}

                {showLinks && (
                  <div className="dash-card dash-creator-analytics-card">
                    <div className="dash-card-head">
                      <div className="dash-min0">
                        <h3 className="dash-card-title">{t('conexoes.linkHealth')}</h3>
                        <p className="dash-creator-section-desc">
                          {formatCount(linked)} / {formatCount(Math.max(pipeline, linked))}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <DashRing
                        value={share(linked, Math.max(pipeline, 1))}
                        label={`${Math.round(share(linked, Math.max(pipeline, 1)))}%`}
                        tone="blue"
                      />
                      <ul className="dash-rows min-w-0 flex-1">
                        <li className="dash-row">
                          <span className="dash-row-main dash-row-title">{t('conexoes.funnel.linked')}</span>
                          <span className="dash-chip dash-chip--good">{formatCount(linked)}</span>
                        </li>
                        <li className="dash-row">
                          <span className="dash-row-main dash-row-title">{t('conexoes.funnel.invited')}</span>
                          <span className="dash-chip dash-chip--accent">{formatCount(invited)}</span>
                        </li>
                        <li className="dash-row">
                          <span className="dash-row-main dash-row-title">{t('conexoes.funnel.need')}</span>
                          <span className="dash-chip">{formatCount(needLink.length)}</span>
                        </li>
                      </ul>
                    </div>
                  </div>
                )}

                {showLinks && (
                  <div className="dash-card dash-creator-analytics-card">
                    <div className="dash-card-head">
                      <h3 className="dash-card-title">{t('conexoes.funnel')}</h3>
                    </div>
                    <ul className="dash-rows">
                      {funnel.map((step) => {
                        const Icon = step.icon;
                        return (
                          <li key={step.key} className="dash-row">
                            <Icon className="h-4 w-4 shrink-0" style={{ color: 'var(--dash-muted)' }} aria-hidden="true" />
                            <span className="dash-row-main dash-row-title">{step.label}</span>
                            <span className="dash-row-value">{formatCount(step.value)}</span>
                            <DashMeter value={step.value} max={funnelTop} label={step.label} />
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {showLinks && (
                  <div className="dash-creator-content">
                    <div className="dash-creator-latest dash-creator-latest--post" style={{ cursor: 'default' }}>
                      <div className="dash-creator-latest-face dash-creator-latest-face--post" style={{ minHeight: 160, padding: 14, background: 'var(--dash-card)' }}>
                        <p className="dash-creator-metric-label">{t('conexoes.budget')}</p>
                        <p className="dash-creator-metric-value" style={{ marginTop: 8 }}>
                          {stats?.budget.currency
                            ? money(stats.budget.total, stats.budget.currency)
                            : '—'}
                        </p>
                        <p className="dash-creator-section-desc" style={{ marginTop: 8 }}>
                          {stats && stats.budget.other_currencies > 0
                            ? t('relocation.stat.budgetHint', { count: stats.budget.other_currencies })
                            : t('relocation.stat.budgetOpen')}
                        </p>
                      </div>
                      <div className="dash-creator-latest-foot">
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t('conexoes.metric.open')}: {formatCount(open)} · {t('relocation.status.on_hold')}: {formatCount(onHold)}</span>
                      </div>
                    </div>
                    <div className="dash-creator-stack">
                      <div className="dash-creator-stack-card">
                        <p className="dash-creator-metric-label">{t('conexoes.metric.open')}</p>
                        <p className="dash-creator-metric-value">{formatCount(open)}</p>
                      </div>
                      <div className="dash-creator-stack-card">
                        <p className="dash-creator-metric-label">{t('relocation.status.closed')}</p>
                        <p className="dash-creator-metric-value">{formatCount(closed)}</p>
                      </div>
                      <div className="dash-creator-stack-card">
                        <p className="dash-creator-metric-label">{t('conexoes.metric.overdue')}</p>
                        <p className="dash-creator-metric-value">{formatCount(overdue)}</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {showLinks && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <button
                    type="button"
                    id="conexoes-upcoming-title"
                    className="dash-creator-section-title"
                    onClick={() => setTab('links')}
                  >
                    {t('conexoes.upcoming')}
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <p className="dash-creator-section-desc">{t('conexoes.upcomingBody')}</p>
                </div>
                {!stats || stats.upcoming.length === 0 ? (
                  <p className="dash-empty">
                    <CalendarClock className="mr-2 inline h-4 w-4" aria-hidden="true" />
                    {t('conexoes.upcomingEmpty')}
                  </p>
                ) : (
                  <div className="dash-creator-community">
                    {stats.upcoming.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="dash-creator-community-row"
                        onClick={() => navigate(`/conexoes/casos/${item.id}`)}
                      >
                        <span className="dash-avatar" style={{ background: 'var(--dash-accent)', color: 'var(--dash-accent-ink)' }} aria-hidden="true">
                          <CalendarClock className="h-4 w-4" />
                        </span>
                        <span className="dash-creator-community-main">
                          <p className="dash-creator-community-name">
                            {item.employee_name}
                            <span className="dash-creator-community-meta"> · {formatDate(item.target_date)}</span>
                          </p>
                          <p className="dash-creator-community-text">
                            {countryName(item.destination_country)} · {t(`relocation.stage.${item.stage}`)}
                          </p>
                        </span>
                        <span className="dash-chip">{t(`relocation.stage.${item.stage}`)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {showHired && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <button
                    type="button"
                    id="conexoes-hired-preview-title"
                    className="dash-creator-section-title"
                    onClick={() => setTab('hired')}
                  >
                    {t('conexoes.hiredPreview')}
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <p className="dash-creator-section-desc">
                    {t('conexoes.hiredPreviewBody', { count: formatCount(hiredRows.length) })}
                  </p>
                </div>
                {hiredRows.length === 0 ? (
                  <p className="dash-empty">
                    <Briefcase className="mr-2 inline h-4 w-4" aria-hidden="true" />
                    {t('conexoes.hiredEmpty')}
                  </p>
                ) : (
                  <div className="dash-creator-community">
                    {hiredRows.slice(0, 5).map((row) => {
                      const userId = row.applicant_id ?? row.candidate.id;
                      const linkedHire = userId ? linkedUserIds.has(userId) : false;
                      return (
                        <button
                          key={row.id}
                          type="button"
                          className="dash-creator-community-row"
                          onClick={() => setTab('hired')}
                        >
                          <Avatar name={row.candidate.full_name} url={row.candidate.avatar_url} size={40} />
                          <span className="dash-creator-community-main">
                            <p className="dash-creator-community-name">
                              {row.candidate.full_name ?? t('members.unnamed')}
                              <span className="dash-creator-community-meta">
                                {' · '}
                                {linkedHire ? t('conexoes.funnel.linked') : t('conexoes.funnel.need')}
                              </span>
                            </p>
                            <p className="dash-creator-community-text">{row.job.title}</p>
                          </span>
                          {linkedHire
                            ? <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--dash-good)' }} aria-hidden="true" />
                            : <Link2 className="h-4 w-4 shrink-0" style={{ color: 'var(--dash-muted)' }} aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {showLinks && (
        <section
          ref={linksRef}
          id="conexoes-links"
          aria-labelledby="conexoes-links-title"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          data-testid="conexoes-links-panel"
        >
          <div>
            <button
              type="button"
              id="conexoes-links-title"
              className="dash-creator-section-title"
              onClick={() => setTab('links')}
            >
              {t('conexoes.tab.links')}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <p className="dash-creator-section-desc">{t('conexoes.linksLead')}</p>
          </div>
          <RelocationHome embedded listFocus />
        </section>
      )}

      {showHired && (
        <section
          ref={hiredRef}
          id="conexoes-hired"
          aria-labelledby="conexoes-hired-title"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          data-testid="conexoes-hired-panel"
        >
          <HiredConnections />
        </section>
      )}

      <section
        ref={toolsRef}
        id="conexoes-tools"
        aria-labelledby="conexoes-shortcuts-title"
        style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        data-testid="conexoes-tools-panel"
      >
        <button
          type="button"
          id="conexoes-shortcuts-title"
          className="dash-creator-section-title"
          onClick={() => setTab('tools')}
        >
          {t('conexoes.shortcuts')}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="dash-creator-rail">
          {shortcuts.map((card) => {
            const Icon = card.icon;
            return (
              <button key={card.key} type="button" className="dash-creator-rail-card" onClick={card.onOpen}>
                <span className={`dash-creator-rail-icon dash-creator-rail-icon--${card.tone}`} aria-hidden="true">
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
          <h2 className="dash-creator-section-title" style={{ cursor: 'default' }}>{t('conexoes.other')}</h2>
          <nav aria-label={t('conexoes.other')} className="dash-creator-other" style={{ marginTop: 10 }}>
            {otherTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button key={tool.key} type="button" className="dash-creator-other-card" onClick={tool.onOpen}>
                  <span className={`dash-creator-other-icon dash-creator-other-icon--${tool.tone}`} aria-hidden="true">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="dash-creator-other-label">{tool.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </section>
    </DashPage>
  );
}
