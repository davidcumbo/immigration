import { useState } from 'react';
import { ExternalLink, Link2, Megaphone, Unlink } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner, Stat } from '../ui';
import { useBusinessT } from '../i18n';
import { safeExternalHref } from '../../lib/safeUrl';
import { adsAccountUrl, formatMoney } from './adsLink';

export interface LinkedAccount {
  id: string;
  name: string;
  status: string;
  verification_level: string;
  currency: string;
  tier: string;
  my_role: string | null;
  active_campaigns: number;
  spend_month_cents: number;
}

export interface AdsOverview {
  accounts: LinkedAccount[];
  linkable: Array<{ id: string; name: string; currency: string }>;
}

/**
 * HIMMIH Ads inside Business: which advertiser accounts the organization owns, with aggregates
 * only, and the way into ads.immitrip.com. Campaigns, creatives and billing stay in Ads, under
 * Ads roles: linking an account here gives nobody access to it.
 */
export function AdsHome() {
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const overview = useRpc<AdsOverview>('business_ads_overview', organization ? { p_org_id: organization.id } : null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (overview.error) return <ErrorNote message={overview.error} onRetry={overview.reload} />;
  if (!overview.data || !organization) return <Spinner />;
  const { accounts, linkable } = overview.data;
  const isOwner = organization.role === 'OWNER';

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setChoice('');
      overview.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  // Spend is summed per currency: accounts may bill in different ones.
  const spend = new Map<string, number>();
  for (const account of accounts) spend.set(account.currency, (spend.get(account.currency) ?? 0) + Number(account.spend_month_cents || 0));
  const spendText = spend.size ? [...spend].map(([currency, cents]) => formatMoney(cents, currency)).join(' · ') : formatMoney(0, 'USD');

  return (
    <div className="flex flex-col gap-5" data-testid="business-ads">
      <PageHeader title={t('product.ads.title')} description={t('ads.description')}
        actions={(
          <a href={safeExternalHref(adsAccountUrl(null))} target="_blank" rel="noopener noreferrer" className="biz-btn-primary">
            {t('ads.open')}<ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        )} />
      <ErrorNote message={error} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t('ads.stat.accounts')} value={accounts.length} />
        <Stat label={t('ads.stat.activeCampaigns')} value={accounts.reduce((sum, a) => sum + Number(a.active_campaigns || 0), 0)} />
        <Stat label={t('ads.stat.spendMonth')} value={spendText} />
      </div>

      <Card title={t('ads.accounts')} flush>
        {accounts.length === 0 ? (
          <EmptyState icon={<Megaphone className="h-6 w-6" aria-hidden="true" />} title={t('ads.noAccounts')} body={t('ads.noAccountsBody')} />
        ) : (
          <ul className="divide-y divide-biz-border">
            {accounts.map((account) => (
              <li key={account.id} className="biz-action-row">
                <div className="biz-action-row-main min-w-0">
                  <p className="font-bold text-biz-text">{account.name}</p>
                  <p className="text-xs text-biz-muted">
                    {t('ads.activeCampaigns', { count: account.active_campaigns })} · {t('ads.spendMonth', { amount: formatMoney(account.spend_month_cents, account.currency) })}
                  </p>
                  <p className="text-xs text-biz-muted">
                    {account.my_role ? t('ads.yourRole', { role: t(`ads.role.${account.my_role}`) }) : t('ads.noAdsAccess')}
                  </p>
                </div>
                <div className="biz-action-row-actions">
                  {account.my_role && (
                    <a href={safeExternalHref(adsAccountUrl(account.id))} target="_blank" rel="noopener noreferrer" className="biz-btn h-8 biz-btn--keep-label">
                      {t('ads.openAccount')}<ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                  )}
                  {(isOwner || account.my_role === 'OWNER') && (
                    <button type="button" className="biz-btn h-8 biz-btn--keep-label" disabled={busy}
                      onClick={() => { if (window.confirm(t('ads.unlinkConfirm', { name: account.name }))) void act(() => rpc('business_ads_unlink_account', { p_org_id: organization.id, p_account_id: account.id })); }}>
                      <Unlink className="h-4 w-4" aria-hidden="true" />{t('ads.unlink')}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {can('ads.link') && (
        <Card title={t('ads.linkTitle')} description={t('ads.linkDescription')}>
          {linkable.length === 0 ? (
            <p className="text-sm text-biz-muted">{t('ads.nothingToLink')}</p>
          ) : (
            <form className="flex flex-col gap-3 sm:flex-row sm:items-end"
              onSubmit={(event) => { event.preventDefault(); if (choice) void act(() => rpc('business_ads_link_account', { p_org_id: organization.id, p_account_id: choice })); }}>
              <div className="flex-1">
                <Field label={t('ads.account')} htmlFor="biz-ads-link">
                  <select id="biz-ads-link" className="biz-select" value={choice} onChange={(e) => setChoice(e.target.value)} required>
                    <option value="">{t('ads.chooseAccount')}</option>
                    {linkable.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </Field>
              </div>
              <button type="submit" className="biz-btn-primary" disabled={busy || !choice}>
                <Link2 className="h-4 w-4" aria-hidden="true" />{t('ads.link')}
              </button>
            </form>
          )}
        </Card>
      )}

      <Notice>{t('ads.separatePermissions')}</Notice>
    </div>
  );
}
