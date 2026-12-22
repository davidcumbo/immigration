import { useState, type FormEvent } from 'react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { rpc } from '../api';
import { ADVERTISER_TYPES, auditActionLabel, formatDate, ROLE_LABELS, VERIFICATION_LABELS } from '../format';
import { Link } from 'react-router-dom';
import { useAdsTheme } from '../theme';
import { ThemeIcon } from '../ThemeIcon';
import { Card, EmptyState, ErrorNote, Field, Notice, PageHeader, Segmented, Spinner } from '../ui';
import { ADS_LANGUAGES, ADS_LANGUAGE_NAMES, useAdsT, type AdsLanguage } from '../i18n';
import { PlatformVersionFooter } from '../../lib/PlatformVersionFooter';
import type { PlatformLocale } from '../../lib/platformVersion';
import { CookieAnalyticsSettings } from '../../analytics/CookieAnalyticsSettings';

function ActivityLog({ accountId }: { accountId: string }) {
  const { t } = useAdsT();
  const audit = useRpc<Array<{ action: string; actor: string | null; actor_kind: string; created_at: string }>>('ads_list_audit', { p_account_id: accountId, p_limit: 100 });
  return (
    <Card title={t('settings.activityLog')} description={t('settings.activityLogBody')} flush className="mt-4">
      <ErrorNote message={audit.error} onRetry={audit.reload} />
      {audit.loading && !audit.data ? <Spinner /> : !audit.data?.length ? <EmptyState title={t('billing.noActivityTitle')} /> : (
        <div className="max-h-[28rem] overflow-auto">
          <table className="ads-table">
            <caption className="sr-only">{t('settings.activityLog')}</caption>
            <thead><tr><th>{t('settings.when')}</th><th>{t('settings.who')}</th><th>{t('settings.what')}</th></tr></thead>
            <tbody>
              {audit.data.map((row, i) => (
                <tr key={`${row.created_at}-${i}`}>
                  <td className="whitespace-nowrap">{formatDate(row.created_at, true)}</td>
                  <td>{row.actor_kind === 'staff' ? t('user.roleStaff') : row.actor_kind === 'system' ? 'HIMMIH TRIP' : row.actor || t('team.member')}</td>
                  <td>{auditActionLabel(row.action)}</td>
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
  const { t, language, setLanguage } = useAdsT();
  const [theme] = useAdsTheme();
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
      setError(err instanceof Error ? err.message : t('builder.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('nav.settings')} description={t('settings.description')} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={t('getStarted.accountCard')} className="lg:col-span-2">
          <dl className="mb-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div><dt className="text-ads-muted">{t('col.type')}</dt><dd className="font-semibold text-ads-text">{ADVERTISER_TYPES[account.advertiser_type] ?? account.advertiser_type}</dd></div>
            <div><dt className="text-ads-muted">{t('verification.plan')}</dt><dd className="font-semibold text-ads-text">{t(`plan.${account.tier}`)}</dd></div>
            <div><dt className="text-ads-muted">{t('nav.verification')}</dt><dd className="font-semibold text-ads-text">{VERIFICATION_LABELS[account.verification_level]}</dd></div>
            <div><dt className="text-ads-muted">{t('getStarted.page')}</dt><dd className="font-semibold text-ads-text">{summary?.account.business_page?.name ?? '—'}</dd></div>
            <div><dt className="text-ads-muted">{t('settings.currency')}</dt><dd className="font-semibold text-ads-text">{account.currency}</dd></div>
            <div><dt className="text-ads-muted">{t('settings.yourRole')}</dt><dd className="font-semibold text-ads-text">{ROLE_LABELS[account.role]}</dd></div>
          </dl>
          {can('account.manage') ? (
            <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={save}>
              <div className="sm:w-80"><Field label={t('getStarted.accountName')} htmlFor="set-name" hint={t('getStarted.accountNameHint')}>
                <input id="set-name" className="ads-input" value={name} maxLength={120} minLength={2} required onChange={(e) => setName(e.target.value)} />
              </Field></div>
              <button type="submit" className="ads-btn-primary mb-5" disabled={busy}>{t('settings.save')}</button>
            </form>
          ) : <p className="text-sm text-ads-muted">{t('settings.ownersOnly')}</p>}
          {saved && <Notice tone="info">{t('settings.saved')}</Notice>}
          <ErrorNote message={error} />
        </Card>
        <div className="flex flex-col gap-4">
          <Card title={t('looks.title')} description={t('looks.description')}>
            <Link to="/appearance" className="ads-btn inline-flex items-center gap-2">
              <ThemeIcon theme={theme} className="h-4 w-4" />{t(`looks.${theme}`)}
            </Link>
          </Card>
          <Card title={t('looks.accessibilityTitle')} description={t('looks.accessibilityDescription')}>
            <Link to="/accessibility" className="ads-btn inline-flex items-center gap-2">{t('looks.accessibilityTitle')}</Link>
          </Card>
          <Card>
            <CookieAnalyticsSettings />
          </Card>
          <Card title={t('language.label')} description={t('settings.browserOnly')}>
            <Segmented<AdsLanguage> wrap label={t('language.choose')} value={language} onChange={setLanguage}
              options={ADS_LANGUAGES.map((code) => ({ value: code, label: ADS_LANGUAGE_NAMES[code] }))} />
          </Card>
        </div>
      </div>
      {can('audit.read') && <ActivityLog accountId={account.id} />}
      <PlatformVersionFooter language={language as PlatformLocale} productLine="Ads" />
    </>
  );
}
