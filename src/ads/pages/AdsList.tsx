import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { CTA_LABELS, formatDate } from '../format';
import { Card, creativeStillUrl, EmptyState, ErrorNote, PageHeader, Spinner, StatusBadge, VideoBadge } from '../ui';
import { creativeTypeLabel, ratioLabel } from './Creatives';
import { useAdsT } from '../i18n';
import type { AdRow } from '../types';

/** Ads = a creative placed in a campaign's ad set. */
export function AdsList() {
  useCrumb(null);
  const { account } = useAds();
  const { t } = useAdsT();
  const list = useRpc<AdRow[]>('ads_list_ads', account ? { p_account_id: account.id } : null);
  const [query, setQuery] = useState('');
  if (!account) return null;
  const q = query.trim().toLowerCase();
  const rows = (list.data ?? []).filter((a) => !q || `${a.creative.name} ${a.creative.headline} ${a.campaign.name}`.toLowerCase().includes(q));
  return (
    <>
      <PageHeader title={t('nav.ads')} description={t('adsList.description')} />
      <Card flush>
        <div className="border-b border-ads-border p-3">
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">{t('adsList.search')}</span>
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ads-muted" aria-hidden="true" />
            <input className="ads-input pl-8" type="search" placeholder={t('adsList.searchPlaceholder')} value={query} maxLength={120} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        <ErrorNote message={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Spinner /> : !rows.length ? <EmptyState title={t('adsList.emptyTitle')} body={t('adsList.emptyBody')} /> : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">{t('nav.ads')}</caption>
              <thead><tr><th>{t('adsList.ad')}</th><th>{t('col.campaign')}</th><th>{t('adsList.campaignStatus')}</th><th>{t('adsList.creativeReview')}</th><th>{t('adsList.format')}</th><th>{t('creatives.cta')}</th><th>{t('adsList.added')}</th></tr></thead>
              <tbody>
                {rows.map((a) => {
                  const src = creativeStillUrl(a.creative);
                  return (
                    <tr key={a.id}>
                      <td>
                        <span className="flex items-center gap-3">
                          <span className="relative h-9 w-16 shrink-0 overflow-hidden rounded bg-ads-surface-2">
                            {src && <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />}
                            {a.creative.format === 'VIDEO' && <VideoBadge small className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />}
                          </span>
                          <span className="min-w-0"><span className="block max-w-[16rem] truncate font-semibold text-ads-text">{a.creative.headline}</span>
                            <span className="block truncate text-xs text-ads-muted">{a.creative.name} · {a.creative.destination_host}</span></span>
                        </span>
                      </td>
                      <td className="max-w-[14rem]"><Link to={`/campaigns/${a.campaign.id}`} className="block truncate hover:underline">{a.campaign.name}</Link></td>
                      <td><StatusBadge status={a.campaign.status} /></td>
                      <td className="whitespace-nowrap">{['PENDING', 'APPROVED', 'REJECTED'].includes(a.creative.review_status) ? t(`creatives.review.${a.creative.review_status}`) : a.creative.review_status}</td>
                      <td className="whitespace-nowrap">{creativeTypeLabel(a.creative, t)} · {ratioLabel(a.creative.width, a.creative.height)}</td>
                      <td className="whitespace-nowrap">{CTA_LABELS[a.creative.cta] ?? a.creative.cta}</td>
                      <td className="whitespace-nowrap">{formatDate(a.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
