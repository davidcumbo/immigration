import { useState, type FormEvent } from 'react';
import { BadgeCheck, Clock } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, ErrorNote, Field, Notice, PageHeader, Spinner, VerificationBadge } from '../ui';
import { countryName, formatDate } from '../format';
import type { OrganizationDetail } from '../types';
import { useBusinessT } from '../i18n';
import { WEBSITE_RE } from '../OrganizationForm';

export function Verification() {
  const { organization, refresh, bootstrap } = useBusiness();
  const needsRegistration = bootstrap?.flags['business.verification.requireRegistrationNumber'] === true;
  const needsWebsite = bootstrap?.flags['business.verification.requireWebsite'] === true;
  const { t } = useBusinessT();
  const detail = useRpc<OrganizationDetail>('business_get_organization', organization ? { p_org_id: organization.id } : null);
  const [legalName, setLegalName] = useState<string | null>(null);
  const [registration, setRegistration] = useState('');
  const [website, setWebsite] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const org = detail.data;
  if (detail.error) return <ErrorNote message={detail.error} onRetry={detail.reload} />;
  if (!org) return <Spinner />;

  const name = legalName ?? org.legal_name;
  const site = website ?? org.website_url ?? '';
  const latest = org.latest_verification;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!org) return;
    if ((site.trim() && !WEBSITE_RE.test(site.trim())) || (needsWebsite && !site.trim())) {
      setError(t('form.error.website'));
      return;
    }
    if (needsRegistration && !registration.trim()) {
      setError(t('verify.registrationRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await rpc('business_request_verification', {
        p_org_id: org.id, p_legal_name: name.trim(), p_registration_number: registration.trim() || null, p_website_url: site.trim() || null,
      });
      detail.reload();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5" data-testid="business-verification">
      <PageHeader title={t('verify.title')} description={t('verify.description')} actions={<VerificationBadge status={org.verification_status} />} />
      {org.verification_status === 'VERIFIED' && (
        <Notice tone="info" icon={<BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />}>
          {t('verify.verified', { date: formatDate(latest?.reviewed_at) })}
        </Notice>
      )}
      {org.verification_status === 'PENDING' && (
        <Notice icon={<Clock className="mt-0.5 h-4 w-4 shrink-0 text-biz-muted" aria-hidden="true" />}>
          {t('verify.pending', { date: formatDate(latest?.created_at) })}
        </Notice>
      )}
      {org.verification_status === 'REJECTED' && (
        <ErrorNote message={latest?.review_note ? t('verify.rejectedWithNote', { note: latest.review_note }) : t('verify.rejected')} />
      )}
      {(org.verification_status === 'UNVERIFIED' || org.verification_status === 'REJECTED') && (
        <form onSubmit={submit} noValidate>
          <Card title={t('verify.request')} description={t('verify.requestDescription')}>
            <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={t('form.legalName')} htmlFor="biz-ver-legal" required>
                <input id="biz-ver-legal" className="biz-input" data-guide="biz-verify-name" value={name} onChange={(e) => setLegalName(e.target.value)} maxLength={200} required />
              </Field>
              <Field label={t('verify.registration')} htmlFor="biz-ver-reg" hint={t('verify.registrationHint')} required={needsRegistration}>
                <input id="biz-ver-reg" className="biz-input" value={registration} onChange={(e) => setRegistration(e.target.value)} maxLength={80} autoComplete="off" />
              </Field>
              <Field label={t('form.website')} htmlFor="biz-ver-web" hint={t('form.websiteHint')} required={needsWebsite}>
                <input id="biz-ver-web" className="biz-input" type="url" value={site} onChange={(e) => setWebsite(e.target.value)} maxLength={300} placeholder="https://" />
              </Field>
              <Field label={t('form.country')}>
                <p className="flex h-9 items-center text-sm text-biz-text">{countryName(org.country_code)} · {t('verify.taxIdOnFile', { masked: org.tax_id.masked ?? '—' })}</p>
              </Field>
            </div>
            <p className="mt-4 text-xs text-biz-muted">{t('verify.whatWeCheck')}</p>
            <div className="mt-4 flex flex-col gap-3">
              <ErrorNote message={error} />
              <div className="flex justify-end">
                <button type="submit" className="biz-btn-primary" data-guide="biz-verify-submit" disabled={busy || name.trim().length < 2}>{busy ? t('common.sending') : t('verify.submit')}</button>
              </div>
            </div>
          </Card>
        </form>
      )}
    </div>
  );
}
