import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { formatDate, formatMoney, placementLabel } from '../format';
import { targetingSentence } from '../targeting';
import { Card, EmptyState, ErrorNote, PageHeader, Spinner, StatusBadge } from '../ui';
import { useAdsT } from '../i18n';
import type { AdSetRow } from '../types';

export function AdSets() {
  useCrumb(null);
  const { account, bootstrap } = useAds();
  const { t } = useAdsT();
  const list = useRpc<AdSetRow[]>('ads_list_ad_sets', account ? { p_account_id: account.id } : null);
  const [query, setQuery] = useState('');
  if (!account) return null;
  const contextLabels = Object.fromEntries((bootstrap?.config.contexts ?? []).map((c) => [c.code, c.label]));
  const q = query.trim().toLowerCase();
  const rows = (list.data ?? []).filter((s) => !q || `${s.name} ${s.campaign.name}`.toLowerCase().includes(q));
  return (
    <>
      <PageHeader title={t('nav.adSets')} description={t('adSets.description')} />
      <Card flush>
        <div className="border-b border-ads-border p-3">
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">{t('adSets.search')}</span>
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ads-muted" aria-hidden="true" />
            <input className="ads-input pl-8" type="search" placeholder={t('adSets.searchPlaceholder')} value={query} maxLength={120} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        <ErrorNote message={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Spinner /> : !rows.length ? <EmptyState title={t('adSets.emptyTitle')} body={t('adSets.emptyBody')} /> : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">{t('nav.adSets')}</caption>
              <thead><tr><th>{t('col.status')}</th><th>{t('detail.adSet')}</th><th>{t('col.campaign')}</th><th>{t('detail.placements')}</th><th>{t('builder.audience')}</th><th>{t('adSets.bid')}</th><th className="num">{t('nav.ads')}</th><th>{t('col.schedule')}</th></tr></thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <td><StatusBadge status={s.campaign.status} startAt={s.campaign.start_at} /></td>
                    <td className="whitespace-nowrap font-semibold text-ads-text">{s.name}</td>
                    <td className="max-w-[14rem]"><Link to={`/campaigns/${s.campaign.id}`} className="block truncate hover:underline">{s.campaign.name}</Link></td>
                    <td className="whitespace-nowrap">{s.placements.map((p) => placementLabel(p)).join(', ') || '—'}</td>
                    <td className="max-w-[20rem] truncate" title={targetingSentence(s.targeting, contextLabels)}>{targetingSentence(s.targeting, contextLabels)}</td>
                    <td className="whitespace-nowrap">{s.billing_event} · {s.bid_cents ? formatMoney(s.bid_cents, s.campaign.currency) : '—'}</td>
                    <td className="num">{s.ad_count}</td>
                    <td className="whitespace-nowrap text-xs">{formatDate(s.campaign.start_at)} – {formatDate(s.campaign.end_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
