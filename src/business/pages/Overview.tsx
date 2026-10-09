import { Link } from 'react-router-dom';
import { BadgeCheck, Briefcase, CheckCircle2, Circle, Handshake, Link2, Megaphone, Store, Users } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { PendingInvitations } from '../Invitations';
import { Card, ErrorNote, OrgStatusBadge, PageHeader, Spinner, Stat, VerificationBadge } from '../ui';
import { countryName, formatDate, orgTypeLabel, roleLabel, verificationLabel } from '../format';
import type { OrganizationDetail } from '../types';
import { useBusinessT } from '../i18n';

const PRODUCTS = [
  { key: 'talent', flag: 'business.talent.enabled', icon: Briefcase, to: '/jobs' },
  { key: 'market', flag: 'business.market.enabled', icon: Store, to: '/market' },
  { key: 'partners', flag: 'business.partners.enabled', icon: Handshake, to: '/partners' },
  { key: 'ads', flag: 'business.adsIntegration.enabled', icon: Megaphone, to: '/ads' },
] as const;

/** Aggregates only: what is on sale and what waits to be shipped. */
function MarketSummary() {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const data = useRpc<{ listings: { active?: number }; to_fulfil: number }>('business_market_summary', organization ? { p_org_id: organization.id } : null).data;
  if (!data) return null;
  return <span className="text-xs font-semibold text-biz-text-2">{t('overview.marketSummary', { products: data.listings.active ?? 0, orders: data.to_fulfil })}</span>;
}

/** Aggregates only (Business never loads campaigns or offers on its home page). */
function AdsSummary() {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const data = useRpc<{ accounts: Array<{ active_campaigns: number }> }>('business_ads_overview', organization ? { p_org_id: organization.id } : null).data;
  if (!data) return null;
  const campaigns = data.accounts.reduce((sum, a) => sum + Number(a.active_campaigns || 0), 0);
  return <span className="text-xs font-semibold text-biz-text-2">{t('overview.adsSummary', { accounts: data.accounts.length, campaigns })}</span>;
}

function PartnersSummary() {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const data = useRpc<{ profile: { status: string } | null; offers: { live: number } }>('business_partner_overview', organization ? { p_org_id: organization.id } : null).data;
  if (!data) return null;
  return (
    <span className="text-xs font-semibold text-biz-text-2">
      {data.profile ? `${t(`partners.status.${data.profile.status}`)}${data.profile.status === 'APPROVED' ? ` · ${t('overview.partnersLive', { count: data.offers.live })}` : ''}` : t('overview.partnersNotActive')}
    </span>
  );
}

export function Overview() {
  const { organization, bootstrap, can } = useBusiness();
  const { t } = useBusinessT();
  const detail = useRpc<OrganizationDetail>('business_get_organization', organization ? { p_org_id: organization.id } : null);
  const org = detail.data;

  if (detail.error) return <ErrorNote message={detail.error} onRetry={detail.reload} />;
  if (!org) return <Spinner />;

  const steps = [
    { key: 'verify', done: org.verification_status === 'VERIFIED', to: '/verification', show: can('verification.manage') },
    { key: 'invite', done: org.member_count > 1, to: '/members', show: can('members.manage') },
    { key: 'page', done: Boolean(org.page), to: '/organization', show: can('org.manage') },
  ].filter((step) => step.show);

  return (
    <div className="flex flex-col gap-5" data-testid="business-overview">
      <PageHeader
        eyebrow={orgTypeLabel(org.org_type)}
        title={org.name}
        description={<span className="flex flex-wrap items-center gap-2">
          <span>{[org.city, countryName(org.country_code)].filter(Boolean).join(', ')}</span>
          <VerificationBadge status={org.verification_status} />
          <OrgStatusBadge status={org.status} />
        </span>}
      />
      {org.status === 'suspended' && <ErrorNote message={t('overview.suspended')} />}
      <PendingInvitations />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t('overview.members')} value={org.member_count} hint={t('overview.yourRole', { role: roleLabel(org.role) })} />
        <Stat label={t('overview.verification')} value={verificationLabel(org.verification_status)}
          hint={org.latest_verification?.reviewed_at ? t('overview.reviewedOn', { date: formatDate(org.latest_verification.reviewed_at) }) : undefined} />
        <Stat label={t('overview.since')} value={formatDate(org.created_at)} />
      </div>

      {steps.length > 0 && steps.some((step) => !step.done) && (
        <Card title={t('overview.nextSteps')}>
          <ol className="flex flex-col gap-2">
            {steps.map((step) => (
              <li key={step.key}>
                <Link to={step.to} className="flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-biz-hover">
                  {step.done
                    ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />
                    : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-biz-muted" aria-hidden="true" />}
                  <span>
                    <span className="block text-sm font-bold text-biz-text">
                      {t(`overview.step.${step.key}.title`)}
                      <span className="sr-only"> — {step.done ? t('common.done') : t('common.toDo')}</span>
                    </span>
                    <span className="block text-xs text-biz-muted">{t(`overview.step.${step.key}.body`)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <section aria-labelledby="biz-products">
        <h2 id="biz-products" className="mb-3 text-sm font-bold uppercase tracking-wider text-biz-muted">{t('overview.products')}</h2>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {PRODUCTS.map(({ key, flag, icon: Icon, to }) => {
            const live = bootstrap?.flags[flag] === true;
            return (
              <Link key={key} to={to} className="biz-card flex flex-col gap-2 p-4 hover:border-biz-border-strong">
                <span className="flex items-center justify-between gap-2">
                  <Icon className="h-5 w-5 text-biz-accent-text" aria-hidden="true" />
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${live ? 'border-biz-accent text-biz-accent-text' : 'border-biz-border text-biz-muted'}`}>
                    {live ? t('product.available') : t('product.comingSoon')}
                  </span>
                </span>
                <span className="font-bold text-biz-text">{t(`product.${key}.title`)}</span>
                <span className="text-sm text-biz-muted">{t(`product.${key}.body`)}</span>
                {live && key === 'ads' && can('ads.link') && <AdsSummary />}
                {live && key === 'partners' && can('partners.read') && <PartnersSummary />}
                {live && key === 'market' && can('market.read') && <MarketSummary />}
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link to="/members" className="biz-card flex items-center gap-3 p-4 hover:border-biz-border-strong">
          <Users className="h-5 w-5 text-biz-accent-text" aria-hidden="true" />
          <span className="text-sm font-bold text-biz-text">{t('overview.manageTeam')}</span>
        </Link>
        <Link to="/organization" className="biz-card flex items-center gap-3 p-4 hover:border-biz-border-strong">
          {org.page ? <Link2 className="h-5 w-5 text-biz-accent-text" aria-hidden="true" /> : <BadgeCheck className="h-5 w-5 text-biz-accent-text" aria-hidden="true" />}
          <span className="text-sm font-bold text-biz-text">{t('overview.organizationProfile')}</span>
        </Link>
      </div>
    </div>
  );
}
