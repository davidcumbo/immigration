import { useState, type FormEvent } from 'react';
import { BadgeCheck, Clock } from 'lucide-react';
import { useAds } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { rpc } from '../api';
import { ADVERTISER_TYPES, VERIFICATION_LABELS } from '../format';
import { Card, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { useAdsT } from '../i18n';

export function Verification() {
  useCrumb(null);
  const { account, summary, can, refreshSummary, refresh } = useAds();
  const { t } = useAdsT();
  const [level, setLevel] = useState('BUSINESS_VERIFIED');
  const [legalName, setLegalName] = useState('');
  const [registration, setRegistration] = useState('');
  const [website, setWebsite] = useState('https://');
  const [country, setCountry] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if (!account) return null;
  if (!summary) return <Spinner />;
  const verified = ['BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED', 'BASIC_VERIFIED'].includes(summary.account.verification_level);
  const status = summary.pending_verification ? t('verification.pending') : VERIFICATION_LABELS[summary.account.verification_level];

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await rpc('ads_request_verification', {
        p_account_id: account!.id, p_requested_level: level, p_legal_name: legalName.trim(), p_registration_number: registration.trim() || null,
        p_website_url: website.trim() === 'https://' ? null : website.trim(), p_country_code: country.trim().toUpperCase(),
      });
      setDone(true);
      refreshSummary();
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('verification.requestFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('nav.verification')} description={t('verification.description')} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={t('verification.cardTitle')} className="lg:col-span-1">
          <dl className="space-y-3 text-sm">
            <div><dt className="text-ads-muted">{t('col.status')}</dt><dd className="mt-0.5 inline-flex items-center gap-1.5 font-semibold text-ads-text">
              {summary.pending_verification ? <Clock className="h-4 w-4" aria-hidden="true" /> : verified ? <BadgeCheck className="h-4 w-4 text-ads-accent-text" aria-hidden="true" /> : null}{status}</dd></div>
            <div><dt className="text-ads-muted">{t('verification.advertiser')}</dt><dd className="font-semibold text-ads-text">{summary.account.name}</dd></div>
            <div><dt className="text-ads-muted">{t('col.type')}</dt><dd className="font-semibold text-ads-text">{ADVERTISER_TYPES[summary.account.advertiser_type]}</dd></div>
            <div><dt className="text-ads-muted">{t('verification.plan')}</dt><dd className="font-semibold text-ads-text">{t(`plan.${summary.account.tier}`)}</dd></div>
          </dl>
          {summary.account.high_risk && (
            <p className="mt-4 text-xs text-ads-muted">{t('verification.highRisk')}</p>
          )}
        </Card>

        <Card title={t('verification.request')} className="lg:col-span-2">
          {summary.pending_verification || done ? (
            <Notice tone="info">{t('verification.underReview')}</Notice>
          ) : !can('account.manage') ? (
            <p className="text-sm text-ads-muted">{t('verification.ownersOnly')}</p>
          ) : (
            <form className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={submit}>
              <Field label={t('verification.level')} htmlFor="v-level">
                <select id="v-level" className="ads-select" value={level} onChange={(e) => setLevel(e.target.value)}>
                  <option value="BASIC_VERIFIED">{t('verification.levelBasic')}</option>
                  <option value="BUSINESS_VERIFIED">{VERIFICATION_LABELS.BUSINESS_VERIFIED}</option>
                  <option value="ENTERPRISE_VERIFIED">{VERIFICATION_LABELS.ENTERPRISE_VERIFIED}</option>
                </select>
              </Field>
              <Field label={t('verification.legalName')} htmlFor="v-legal"><input id="v-legal" className="ads-input" value={legalName} maxLength={200} required minLength={2} onChange={(e) => setLegalName(e.target.value)} /></Field>
              <Field label={t('verification.registration')} htmlFor="v-reg" hint={t('verification.registrationHint')}><input id="v-reg" className="ads-input" value={registration} maxLength={80} onChange={(e) => setRegistration(e.target.value)} /></Field>
              <Field label={t('verification.website')} htmlFor="v-web"><input id="v-web" className="ads-input" type="url" value={website} maxLength={2048} onChange={(e) => setWebsite(e.target.value)} /></Field>
              <Field label={t('verification.country')} htmlFor="v-country" hint={t('getStarted.countryHint')}><input id="v-country" className="ads-input uppercase" value={country} required pattern="[A-Za-z]{2}" onChange={(e) => setCountry(e.target.value.slice(0, 2))} /></Field>
              <div className="flex items-end"><button type="submit" className="ads-btn-primary" disabled={busy}>{t('builder.submitForReview')}</button></div>
              <div className="sm:col-span-2"><ErrorNote message={error} /></div>
            </form>
          )}
        </Card>
      </div>
    </>
  );
}
