import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { targetingParts } from '../targeting';
import { Card, EmptyState, ErrorNote, Notice, PageHeader, Spinner } from '../ui';
import type { AdSetRow } from '../types';

/**
 * HIMMIH audiences are contextual: destination, viewer location, language and context. There
 * are no saved or uploaded audiences and no sensitive attributes, and this page does not pretend
 * otherwise — it shows the audiences your ad sets use and the vocabulary available.
 */
export function Audiences() {
  useCrumb(null);
  const { account, bootstrap } = useAds();
  const list = useRpc<AdSetRow[]>('ads_list_ad_sets', account ? { p_account_id: account.id } : null);
  if (!account) return null;
  const contexts = bootstrap?.config.contexts ?? [];
  const contextLabels = Object.fromEntries(contexts.map((c) => [c.code, c.label]));
  return (
    <>
      <PageHeader title="Audiences" description="Contextual audiences for travel, study and migration. Set them per ad set in the campaign builder." />
      <div className="mb-4">
        <Notice icon={<ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ads-accent-text" aria-hidden="true" />}>
          HIMMIH never targets by health, religion, ethnicity, sexual orientation, political opinion, union membership, biometrics or immigration difficulties,
          and people known to be under 18 only see contextual ads. Saved and custom audiences are not available.
        </Notice>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Audiences in use" flush className="xl:col-span-2">
          <ErrorNote message={list.error} onRetry={list.reload} />
          {list.loading && !list.data ? <Spinner /> : !list.data?.length ? <EmptyState title="No audiences yet" body="Audiences are defined in each campaign's Audience step." /> : (
            <div className="overflow-x-auto">
              <table className="ads-table">
                <caption className="sr-only">Audiences by ad set</caption>
                <thead><tr><th>Campaign</th><th>Destinations</th><th>Viewer location</th><th>Languages</th><th>Contexts</th></tr></thead>
                <tbody>
                  {list.data.map((s) => {
                    const parts = Object.fromEntries(targetingParts(s.targeting, contextLabels));
                    return (
                      <tr key={s.id}>
                        <td className="max-w-[14rem]"><Link to={`/campaigns/${s.campaign.id}`} className="block truncate font-semibold text-ads-text hover:underline">{s.campaign.name}</Link></td>
                        <td className="max-w-[12rem] truncate">{parts.Destinations}</td>
                        <td className="max-w-[12rem] truncate">{parts['Viewer location']}</td>
                        <td className="max-w-[10rem] truncate">{parts.Languages}</td>
                        <td className="max-w-[14rem] truncate">{parts.Contexts}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Available contexts" description="Policy-reviewed categories">
          <ul className="space-y-1.5">
            {contexts.map((c) => (
              <li key={c.code} className="flex items-center justify-between gap-2 text-sm">
                <span className="text-ads-text-2">{c.label}</span>
                {c.high_risk && <span className="text-xs text-ads-muted">verified advertisers</span>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
