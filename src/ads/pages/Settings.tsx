import { useState, type FormEvent } from 'react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { rpc } from '../api';
import { ADVERTISER_TYPES, formatDate, ROLE_LABELS, VERIFICATION_LABELS } from '../format';
import { useAdsTheme } from '../theme';
import { Card, EmptyState, ErrorNote, Field, Notice, PageHeader, Segmented, Spinner } from '../ui';

function ActivityLog({ accountId }: { accountId: string }) {
  const audit = useRpc<Array<{ action: string; actor: string | null; actor_kind: string; created_at: string }>>('ads_list_audit', { p_account_id: accountId, p_limit: 100 });
  return (
    <Card title="Activity log" description="Append-only record of changes to this account" flush className="mt-4">
      <ErrorNote message={audit.error} onRetry={audit.reload} />
      {audit.loading && !audit.data ? <Spinner /> : !audit.data?.length ? <EmptyState title="No activity yet" /> : (
        <div className="max-h-[28rem] overflow-auto">
          <table className="ads-table">
            <caption className="sr-only">Activity log</caption>
            <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>
              {audit.data.map((row, i) => (
                <tr key={`${row.created_at}-${i}`}>
                  <td className="whitespace-nowrap">{formatDate(row.created_at, true)}</td>
                  <td>{row.actor_kind === 'staff' ? 'HIMMIH staff' : row.actor_kind === 'system' ? 'HIMMIH' : row.actor || 'Member'}</td>
                  <td>{row.action.replace(/[._]/g, ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function SettingsPage() {
  useCrumb(null);
  const { account, summary, can, refresh, refreshSummary } = useAds();
  const [theme, setTheme] = useAdsTheme();
  const [name, setName] = useState(account?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  if (!account) return null;

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await rpc('ads_update_account', { p_account_id: account!.id, p_name: name.trim(), p_country_code: summary?.account.country_code ?? null });
      await refresh();
      refreshSummary();
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Settings" description="Advertiser account details and your Ads Manager preferences." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Advertiser account" className="lg:col-span-2">
          <dl className="mb-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div><dt className="text-ads-muted">Type</dt><dd className="font-semibold text-ads-text">{ADVERTISER_TYPES[account.advertiser_type] ?? account.advertiser_type}</dd></div>
            <div><dt className="text-ads-muted">Plan</dt><dd className="font-semibold capitalize text-ads-text">{account.tier === 'basic' ? 'Professional' : account.tier}</dd></div>
            <div><dt className="text-ads-muted">Verification</dt><dd className="font-semibold text-ads-text">{VERIFICATION_LABELS[account.verification_level]}</dd></div>
            <div><dt className="text-ads-muted">HIMMIH page</dt><dd className="font-semibold text-ads-text">{summary?.account.business_page?.name ?? '—'}</dd></div>
            <div><dt className="text-ads-muted">Currency</dt><dd className="font-semibold text-ads-text">{account.currency}</dd></div>
            <div><dt className="text-ads-muted">Your role</dt><dd className="font-semibold text-ads-text">{ROLE_LABELS[account.role]}</dd></div>
          </dl>
          {can('account.manage') ? (
            <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={save}>
              <div className="sm:w-80"><Field label="Account name" htmlFor="set-name" hint="Shown on your ads as the advertiser.">
                <input id="set-name" className="ads-input" value={name} maxLength={120} minLength={2} required onChange={(e) => setName(e.target.value)} />
              </Field></div>
              <button type="submit" className="ads-btn-primary mb-5" disabled={busy}>Save</button>
            </form>
          ) : <p className="text-sm text-ads-muted">Only owners and admins can change account details.</p>}
          {saved && <Notice tone="info">Saved.</Notice>}
          <ErrorNote message={error} />
        </Card>
        <Card title="Appearance" description="Stored in this browser only">
          <Segmented label="Appearance" value={theme} onChange={setTheme} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} />
        </Card>
      </div>
      {can('audit.read') && <ActivityLog accountId={account.id} />}
    </>
  );
}
