import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { contextLabel } from '../format';
import { targetingValues } from '../targeting';
import { Card, EmptyState, ErrorNote, Notice, PageHeader, Spinner } from '../ui';
import { useAdsT } from '../i18n';
import type { AdSetRow } from '../types';

/**
 * HIMMIH audiences are contextual: destination, viewer location, language and context. There
 * are no saved or uploaded audiences and no sensitive attributes, and this page does not pretend
 * otherwise — it shows the audiences your ad sets use and the vocabulary available.
 */
export function Audiences() {
  useCrumb(null);
  const { account, bootstrap } = useAds();
  const { t } = useAdsT();
  const list = useRpc<AdSetRow[]>('ads_list_ad_sets', account ? { p_account_id: account.id } : null);
  if (!account) return null;
  const contexts = bootstrap?.config.contexts ?? [];
  const contextLabels = Object.fromEntries(contexts.map((c) => [c.code, c.label]));
  return (
    <>
      <PageHeader title={t('nav.audiences')} description={t('audiences.description')} />
      <div className="mb-4">
        <Notice icon={<ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ads-accent-text" aria-hidden="true" />}>
          {t('audiences.policy')}
        </Notice>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title={t('audiences.inUse')} flush className="xl:col-span-2">
          <ErrorNote message={list.error} onRetry={list.reload} />
          {list.loading && !list.data ? <Spinner /> : !list.data?.length ? <EmptyState title={t('audiences.emptyTitle')} body={t('audiences.emptyBody')} /> : (
            <div className="overflow-x-auto">
              <table className="ads-table">
                <caption className="sr-only">{t('audiences.tableCaption')}</caption>
                <thead><tr><th>{t('col.campaign')}</th><th>{t('targeting.destinations')}</th><th>{t('targeting.viewerLocation')}</th><th>{t('targeting.languages')}</th><th>{t('targeting.contexts')}</th><th>{t('targeting.engagedPages')}</th></tr></thead>
                <tbody>
                  {list.data.map((s) => {
                    // By code, not by label: indexing by the English label went blank once translated.
                    const values = targetingValues(s.targeting, contextLabels);
                    const any = t('common.any');
                    return (
                      <tr key={s.id}>
                        <td className="max-w-[14rem]"><Link to={`/campaigns/${s.campaign.id}`} className="block truncate font-semibold text-ads-text hover:underline">{s.campaign.name}</Link></td>
                        <td className="max-w-[12rem] truncate">{values.destinations ?? any}</td>
                        <td className="max-w-[12rem] truncate">{values.viewerLocation ?? any}</td>
                        <td className="max-w-[10rem] truncate">{values.languages ?? any}</td>
                        <td className="max-w-[14rem] truncate">{values.contexts ?? any}</td>
                        <td className="max-w-[10rem] truncate">{values.engagedPages ?? any}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title={t('audiences.available')} description={t('audiences.availableBody')}>
          <ul className="space-y-1.5">
            {contexts.map((c) => (
              <li key={c.code} className="flex items-center justify-between gap-2 text-sm">
                <span className="text-ads-text-2">{contextLabel(c.code, c.label)}</span>
                {c.high_risk && <span className="text-xs text-ads-muted">{t('builder.verifiedOnly')}</span>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
