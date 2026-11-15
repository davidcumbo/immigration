/**
 * Ads Manager — native lead form contacts (objective LEADS).
 * Same shell language as Team / Reports: PageHeader, Card, ads-table.
 */

import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { formatDate } from '../format';
import { Card, EmptyState, ErrorNote, PageHeader, Spinner } from '../ui';
import { useAdsT } from '../i18n';

type LeadRow = {
  id: string;
  campaign_id: string;
  ad_unit_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  created_at: string;
};

export function Leads() {
  useCrumb(null);
  const { account, can } = useAds();
  const { t } = useAdsT();
  const canRead = can('reports.read');
  const leads = useRpc<LeadRow[]>('ads_list_leads', account && canRead
    ? { p_account_id: account.id, p_limit: 100, p_offset: 0 }
    : null);

  if (!account) return null;

  return (
    <>
      <PageHeader title={t('nav.leads')} description={t('leads.description')} />
      <ErrorNote message={leads.error} />
      <Card flush>
        {leads.loading && !leads.data ? <Spinner /> : !leads.data || leads.data.length === 0 ? (
          <EmptyState
            title={t('leads.emptyTitle')}
            body={t('leads.emptyDesc')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">{t('leads.tableCaption')}</caption>
              <thead>
                <tr>
                  <th>{t('leads.colName')}</th>
                  <th>{t('leads.colEmail')}</th>
                  <th>{t('leads.colPhone')}</th>
                  <th>{t('leads.colWhen')}</th>
                </tr>
              </thead>
              <tbody>
                {leads.data.map((row) => (
                  <tr key={row.id}>
                    <td className="font-semibold text-ads-text">{row.full_name}</td>
                    <td className="text-ads-text">{row.email}</td>
                    <td className="text-ads-muted">{row.phone || '—'}</td>
                    <td className="text-ads-muted">{formatDate(row.created_at)}</td>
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
