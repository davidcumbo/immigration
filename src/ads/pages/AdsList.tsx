import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { mediaUrl } from '../api';
import { CTA_LABELS, formatDate } from '../format';
import { Card, EmptyState, ErrorNote, PageHeader, Spinner, StatusBadge } from '../ui';
import { ratioLabel } from './Creatives';
import type { AdRow } from '../types';

const REVIEW: Record<string, string> = { PENDING: 'Not yet reviewed', APPROVED: 'Approved', REJECTED: 'Not approved' };

/** Ads = a creative placed in a campaign's ad set. */
export function AdsList() {
  useCrumb(null);
  const { account } = useAds();
  const list = useRpc<AdRow[]>('ads_list_ads', account ? { p_account_id: account.id } : null);
  const [query, setQuery] = useState('');
  if (!account) return null;
  const q = query.trim().toLowerCase();
  const rows = (list.data ?? []).filter((a) => !q || `${a.creative.name} ${a.creative.headline} ${a.campaign.name}`.toLowerCase().includes(q));
  return (
    <>
      <PageHeader title="Ads" description="Each ad is a creative running in a campaign. Add or remove ads from the campaign builder." />
      <Card flush>
        <div className="border-b border-ads-border p-3">
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">Search ads</span>
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ads-muted" aria-hidden="true" />
            <input className="ads-input pl-8" type="search" placeholder="Search by creative or campaign" value={query} maxLength={120} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        <ErrorNote message={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Spinner /> : !rows.length ? <EmptyState title="No ads yet" body="Ads appear here once a creative is added to a campaign." /> : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">Ads</caption>
              <thead><tr><th>Ad</th><th>Campaign</th><th>Campaign status</th><th>Creative review</th><th>Format</th><th>Call to action</th><th>Added</th></tr></thead>
              <tbody>
                {rows.map((a) => {
                  const src = mediaUrl(a.creative.media_key);
                  return (
                    <tr key={a.id}>
                      <td>
                        <span className="flex items-center gap-3">
                          <span className="h-9 w-16 shrink-0 overflow-hidden rounded bg-ads-surface-2">{src && <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />}</span>
                          <span className="min-w-0"><span className="block max-w-[16rem] truncate font-semibold text-ads-text">{a.creative.headline}</span>
                            <span className="block truncate text-xs text-ads-muted">{a.creative.name} · {a.creative.destination_host}</span></span>
                        </span>
                      </td>
                      <td className="max-w-[14rem]"><Link to={`/campaigns/${a.campaign.id}`} className="block truncate hover:underline">{a.campaign.name}</Link></td>
                      <td><StatusBadge status={a.campaign.status} /></td>
                      <td className="whitespace-nowrap">{REVIEW[a.creative.review_status] ?? a.creative.review_status}</td>
                      <td className="whitespace-nowrap">Image · {ratioLabel(a.creative.width, a.creative.height)}</td>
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
