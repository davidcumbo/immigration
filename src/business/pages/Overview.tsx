import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Briefcase, CheckCircle2, Circle, Handshake, Megaphone, Store } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { PendingInvitations } from '../Invitations';
import { PlanBanner } from '../plans/PlanGate';
import { ErrorNote, OrgStatusBadge, VerificationBadge } from '../ui';
import { auditActionLabel, countryName, formatCount, formatDate, formatDateTime, orgTypeLabel, roleLabel, verificationLabel } from '../format';
import { coins } from '../market/shared';
import { formatMoney } from '../adsProduct/adsLink';
import { PIPELINE } from '../talent/types';
import { MARKET_ORDER_STATUSES } from '../../market/vocabulary';
import type { AdsOverview } from '../adsProduct/AdsHome';
import type { MarketSummary } from '../market/types';
import type { PartnerOverview } from '../partners/partners';
import type { TalentSummary } from '../talent/types';
import type { AuditEntry, OrganizationDetail } from '../types';
import { useBusinessT } from '../i18n';
import {
  DashAvatar, DashBars, DashCard, DashCluster, DashFigure, DashGreeting, DashGrid, DashMeter, DashPage, DashRing, DashSkeleton, dayPart,
} from '../../dashboard/DashKit';

/**
 * The organization's dashboard (the owner, 2026-10-24: "exatamente assim como neste vídeo e com
 * essas todas animações … sem pesar a plataforma"): the team with the products, four small figures
 * (orange: what needs someone first), one chart, the next steps, the recent activity, then what
 * each product has to show. Every figure is a database aggregate read by the summaries the
 * products already use; a product that is off, or that this member may not read, is never asked.
 */

const PRODUCTS = [
  { key: 'talent', label: 'nav.talent', flag: 'business.talent.enabled', icon: Briefcase, to: '/jobs' },
  { key: 'market', label: 'nav.market', flag: 'business.market.enabled', icon: Store, to: '/market' },
  { key: 'partners', label: 'nav.partners', flag: 'business.partners.enabled', icon: Handshake, to: '/partners' },
  { key: 'ads', label: 'nav.ads', flag: 'business.adsIntegration.enabled', icon: Megaphone, to: '/ads' },
] as const;

/** The chart's bars: the open funnel, and the orders still moving or delivered. */
const FUNNEL = PIPELINE.filter((stage) => stage !== 'REJECTED');
const SHIPPING = MARKET_ORDER_STATUSES.filter((status) => status !== 'cancelled');

const SKELETON = [{ span: 4, height: 260 }, { span: 4, height: 260 }, { span: 4, height: 260 }, { span: 4, height: 220 }, { span: 8, height: 220 }] as const;

/** One small card: a number that counts up, or a word. */
interface Figure { key: string; label: string; to?: string; value?: number; format?: (value: number) => string; text?: string; hint?: string }

export function Overview() {
  const { organization, bootstrap, can } = useBusiness();
  const { t } = useBusinessT();
  const orgArgs = organization ? { p_org_id: organization.id } : null;
  const live = (flag: string) => bootstrap?.flags[flag] === true;
  const showActivity = can('audit.read');

  const detail = useRpc<OrganizationDetail>('business_get_organization', orgArgs);
  const market = useRpc<MarketSummary>('business_market_summary', live('business.market.enabled') && can('market.read') ? orgArgs : null);
  const talent = useRpc<TalentSummary>('business_talent_summary', live('business.talent.enabled') && can('talent.read') ? orgArgs : null);
  const ads = useRpc<AdsOverview>('business_ads_overview', live('business.adsIntegration.enabled') && can('ads.link') ? orgArgs : null);
  const partners = useRpc<PartnerOverview>('business_partner_overview', live('business.partners.enabled') && can('partners.read') ? orgArgs : null);
  const audit = useRpc<AuditEntry[]>('business_list_audit', organization && showActivity ? { p_org_id: organization.id, p_before: null, p_limit: 6 } : null);
  const org = detail.data;

  if (detail.error) return <ErrorNote message={detail.error} onRetry={detail.reload} />;
  // The page arrives whole: which figures, chart and cards it shows depends on the summaries.
  if (!org || market.loading || talent.loading || ads.loading || partners.loading) return <DashSkeleton blocks={SKELETON} />;

  const firstName = (bootstrap?.access.display_name ?? '').trim().split(/\s+/)[0] || t('account.you');
  const steps = [
    { key: 'verify', done: org.verification_status === 'VERIFIED', to: '/verification', show: can('verification.manage') },
    { key: 'invite', done: org.member_count > 1, to: '/members', show: can('members.manage') },
    { key: 'page', done: Boolean(org.page), to: '/organization', show: can('org.manage') },
  ].filter((step) => step.show);
  const stepsDone = steps.filter((step) => step.done).length;
  const setupOpen = stepsDone < steps.length;
  const progress = t('dash.setupProgress', { done: stepsDone, total: steps.length });

  const shop = market.data;
  const hiring = talent.data;
  const adAccounts = ads.data?.accounts ?? [];
  const figures: Figure[] = [];
  if (shop) {
    figures.push(
      { key: 'toFulfil', label: t('market.stat.toFulfil'), value: shop.to_fulfil, to: '/market/orders', hint: t('market.stat.toFulfilHint', { shipped: shop.orders.shipped ?? 0 }) },
      { key: 'revenue', label: t('market.stat.revenue30'), value: Number(shop.revenue.last_30_days || 0), format: coins, to: '/market', hint: t('market.stat.revenueTotal', { total: coins(shop.revenue.total) }) },
    );
  }
  if (hiring) {
    figures.push(
      { key: 'newApplications', label: t('talent.stat.newApplications'), value: hiring.applications.APPLIED ?? 0, to: '/jobs' },
      { key: 'openJobs', label: t('talent.stat.openJobs'), value: hiring.jobs.OPEN ?? 0, to: '/jobs' },
    );
  }
  if (ads.data) figures.push({ key: 'campaigns', label: t('ads.stat.activeCampaigns'), value: adAccounts.reduce((n, account) => n + Number(account.active_campaigns || 0), 0), to: '/ads' });
  if (partners.data?.profile) figures.push({ key: 'offers', label: t('partners.stat.live'), value: partners.data.offers.live, to: '/partners' });
  figures.push(
    { key: 'verification', label: t('overview.verification'), text: verificationLabel(org.verification_status), to: can('verification.manage') ? '/verification' : undefined,
      hint: org.latest_verification?.reviewed_at ? t('overview.reviewedOn', { date: formatDate(org.latest_verification.reviewed_at) }) : undefined },
    { key: 'since', label: t('overview.since'), text: formatDate(org.created_at), to: '/organization' },
  );

  // One chart: the most telling one the organization has data for.
  const funnel = hiring ? FUNNEL.map((stage) => ({ key: stage, label: t(`talent.stage.${stage}`), value: hiring.applications[stage] ?? 0 })) : [];
  const orders = shop ? SHIPPING.map((status) => ({ key: status, label: t(`market.orderStatus.${status}`), value: shop.orders[status] ?? 0 })) : [];
  const chart = funnel.some((bar) => bar.value > 0) ? { title: t('dash.chart.applications'), to: '/jobs', data: funnel }
    : orders.some((bar) => bar.value > 0) ? { title: t('dash.chart.orders'), to: '/market/orders', data: orders }
      : null;

  // The first row ends with the chart, else the next steps, else the activity.
  const third = chart ? 'chart' : setupOpen ? 'setup' : showActivity ? 'activity' : 'products';
  const setupBelow = setupOpen && third !== 'setup';
  const activityBelow = showActivity && third !== 'activity';

  let order = 0;
  const next = () => order++;
  const seeAll = (to: string) => <Link to={to} className="dash-btn">{t('dash.seeAll')}</Link>;

  const setupCard = (span: 4 | 12) => (
    <DashCard key="setup" span={span} index={next()} title={t('overview.nextSteps')} description={progress}>
      <div className="flex items-center gap-4">
        <DashRing value={(stepsDone / steps.length) * 100} label={progress} />
        <ul className="dash-rows min-w-0 flex-1">
          {steps.map((step) => (
            <li key={step.key}>
              <Link to={step.to} className="dash-row">
                {step.done
                  ? <CheckCircle2 className="h-4 w-4 shrink-0 dash-good-text" aria-hidden="true" />
                  : <Circle className="h-4 w-4 shrink-0 dash-muted-text" aria-hidden="true" />}
                <span className="dash-row-main">
                  <span className="dash-row-title">
                    {t(`overview.step.${step.key}.title`)}
                    <span className="sr-only"> — {step.done ? t('common.done') : t('common.toDo')}</span>
                  </span>
                  <span className="dash-row-desc">{t(`overview.step.${step.key}.body`)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </DashCard>
  );

  const activityCard = (span: 4 | 8 | 12) => (
    <DashCard key="activity" span={span} index={next()} title={t('activity.title')} action={seeAll('/activity')}>
      {audit.error ? <ErrorNote message={audit.error} onRetry={audit.reload} />
        : !audit.data ? <div className="dash-skeleton" style={{ height: 180 }} />
          : audit.data.length === 0 ? <p className="dash-empty">{t('activity.empty')}</p>
            : (
              <ul className="dash-rows">
                {audit.data.map((entry) => {
                  const actor = entry.actor_kind === 'staff' ? t('activity.byStaff') : entry.actor_kind === 'system' ? t('activity.bySystem') : (entry.actor_name ?? t('members.unnamed'));
                  return (
                    <li key={entry.id} className="dash-row">
                      <DashAvatar name={actor} />
                      <span className="dash-row-main">
                        <span className="dash-row-title">{auditActionLabel(entry.action)}</span>
                        <span className="dash-row-desc">{actor} · <time dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time></span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
    </DashCard>
  );

  const productsCard = () => (
    <DashCard key="products" span={4} index={next()} title={t('overview.products')}>
      <ul className="dash-rows">
        {PRODUCTS.map(({ key, icon: Icon, to }) => (
          <li key={key}>
            <Link to={to} className="dash-row">
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="dash-row-main">
                <span className="dash-row-title">{t(`product.${key}.title`)}</span>
                <span className="dash-row-desc">{t(`product.${key}.body`)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </DashCard>
  );

  // What each product has to show, two to a row.
  const extras: Array<(span: 6 | 12) => ReactNode> = [];
  if (shop && shop.top_products.length > 0) {
    const best = Math.max(...shop.top_products.map((product) => product.sales_count));
    extras.push((span) => (
      <DashCard key="top" span={span} index={next()} title={t('market.topProducts')} action={seeAll('/market')}>
        <ul className="dash-rows">
          {shop.top_products.map((product) => (
            <li key={product.id}>
              <Link to={`/market/${product.id}`} className="dash-row">
                <span className="dash-row-main" style={{ gap: 8 }}>
                  <span className="flex items-center justify-between gap-3">
                    <span className="dash-row-title">{product.name}</span>
                    <span className="dash-row-value">{t('market.soldCount', { count: product.sales_count })}</span>
                  </span>
                  <DashMeter value={product.sales_count} max={best} label={product.name} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </DashCard>
    ));
  }
  if (hiring && hiring.upcoming_interviews.length > 0) {
    extras.push((span) => (
      <DashCard key="interviews" span={span} index={next()} title={t('talent.upcoming')} action={seeAll('/jobs')}>
        <ul className="dash-rows">
          {hiring.upcoming_interviews.map((interview) => (
            <li key={interview.id}>
              <Link to={`/jobs/applications/${interview.application_id}`} className="dash-row">
                <DashAvatar name={interview.candidate ?? t('members.unnamed')} />
                <span className="dash-row-main">
                  <span className="dash-row-title">{interview.candidate ?? t('members.unnamed')}</span>
                  <span className="dash-row-desc">{interview.job} · {t(`talent.mode.${interview.mode}`)}</span>
                </span>
                <time className="dash-row-meta" dateTime={interview.scheduled_at}>{formatDateTime(interview.scheduled_at)}</time>
              </Link>
            </li>
          ))}
        </ul>
      </DashCard>
    ));
  }
  if (adAccounts.length > 0) {
    extras.push((span) => (
      <DashCard key="ads" span={span} index={next()} title={t('ads.accounts')} action={seeAll('/ads')}>
        <ul className="dash-rows">
          {adAccounts.map((account) => (
            <li key={account.id} className="dash-row">
              <DashAvatar name={account.name} />
              <span className="dash-row-main">
                <span className="dash-row-title">{account.name}</span>
                <span className="dash-row-desc">{t('ads.activeCampaigns', { count: account.active_campaigns })}</span>
              </span>
              <span className="dash-row-value">{t('ads.spendMonth', { amount: formatMoney(account.spend_month_cents, account.currency) })}</span>
            </li>
          ))}
        </ul>
      </DashCard>
    ));
  }

  return (
    <DashPage testId="business-overview">
      <DashGreeting
        text={t(`dash.greeting.${dayPart()}`, { name: firstName })}
        subtitle={[org.name, orgTypeLabel(org.org_type), [org.city, countryName(org.country_code)].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
        // Narrow screens already show the verification next to the name in the top bar.
        actions={<span className="hidden flex-wrap items-center gap-2 lg:flex"><VerificationBadge status={org.verification_status} /><OrgStatusBadge status={org.status} /></span>}
      />
      {org.status === 'suspended' && <ErrorNote message={t('overview.suspended')} />}
      <PendingInvitations />
      <PlanBanner />

      <DashGrid>
        <DashCard span={4} index={next()} lift title={t('overview.members')} action={<span className="dash-chip">{roleLabel(org.role)}</span>}>
          <DashFigure value={org.member_count} format={formatCount} />
          <div className="dash-actions">
            <Link to="/members" className="dash-btn dash-btn--ink">{t('overview.manageTeam')}</Link>
            <Link to="/organization" className="dash-btn">{t('overview.organizationProfile')}</Link>
            {live('business.plans.enabled') && (
              <Link to="/plan" className="dash-btn">{t('nav.plan')}</Link>
            )}
          </div>
          <p className="dash-tile-label">{t('overview.products')}</p>
          <div className="dash-tiles">
            {PRODUCTS.map(({ key, label, flag, icon: Icon, to }) => (
              <Link key={key} to={to} className="dash-tile">
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="dash-tile-value">{t(label)}</span>
                <span className={live(flag) ? 'dash-chip dash-chip--good' : 'dash-chip'}>{live(flag) ? t('product.available') : t('product.comingSoon')}</span>
              </Link>
            ))}
          </div>
        </DashCard>

        <DashCluster span={4}>
          {figures.slice(0, 4).map((figure, index) => (
            <DashCard key={figure.key} index={next()} lift tone={index === 0 ? 'accent' : 'default'} title={figure.label}
              action={figure.to && (
                <Link to={figure.to} className="dash-icon-btn" aria-label={t('dash.open', { name: figure.label })}>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}>
              {figure.value !== undefined
                ? <DashFigure value={figure.value} format={figure.format ?? formatCount} small />
                : <p className="dash-figure dash-figure--text">{figure.text}</p>}
              {figure.hint && <p className="dash-card-desc dash-muted-text">{figure.hint}</p>}
            </DashCard>
          ))}
        </DashCluster>

        {third === 'chart' && chart && (
          <DashCard span={4} index={next()} title={chart.title} action={seeAll(chart.to)}>
            <DashBars data={chart.data} label={chart.title} format={formatCount} />
          </DashCard>
        )}
        {third === 'setup' && setupCard(4)}
        {third === 'activity' && activityCard(4)}
        {third === 'products' && productsCard()}

        {setupBelow && setupCard(activityBelow ? 4 : 12)}
        {activityBelow && activityCard(setupBelow ? 8 : 12)}

        {extras.map((card, index) => card(extras.length % 2 === 1 && index === extras.length - 1 ? 12 : 6))}
      </DashGrid>
    </DashPage>
  );
}
