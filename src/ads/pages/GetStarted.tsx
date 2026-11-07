import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAds } from '../AdsContext';
import { rpc } from '../api';
import { ADVERTISER_TYPES, ROLE_LABELS, formatDate } from '../format';
import { Card, ErrorNote, Field, Notice, PageHeader } from '../ui';
import { useCrumb } from '../AdsManagerShell';
import { useAdsT } from '../i18n';
import { navigateToTrustedOrigin, socialOrigin } from '../../lib/adsHandoff';

export function Invitations() {
  const { bootstrap, refresh, selectAccount } = useAds();
  const { t } = useAdsT();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const invitations = bootstrap?.invitations ?? [];
  if (!invitations.length) return null;

  async function respond(id: string, accept: boolean) {
    setBusy(id);
    setError(null);
    try {
      const result = await rpc<{ ad_account_id: string }>('ads_respond_invitation', { p_invitation_id: id, p_accept: accept });
      await refresh();
      if (accept && result?.ad_account_id) selectAccount(result.ad_account_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('invitations.respondFailed'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title={t('invitations.title')} className="mb-4">
      <ErrorNote message={error} />
      <ul className="divide-y divide-ads-border">
        {invitations.map((invitation) => (
          <li key={invitation.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold text-ads-text">{invitation.account_name}</p>
              <p className="text-sm text-ads-muted">
                {[
                  ROLE_LABELS[invitation.role] ?? invitation.role,
                  invitation.invited_by ? t('invitations.invitedBy', { name: invitation.invited_by }) : null,
                  t('invitations.expires', { date: formatDate(invitation.expires_at) }),
                ].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" className="ads-btn-primary" disabled={busy === invitation.id} onClick={() => respond(invitation.id, true)}>{t('invitations.accept')}</button>
              <button type="button" className="ads-btn" disabled={busy === invitation.id} onClick={() => respond(invitation.id, false)}>{t('invitations.decline')}</button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function GetStarted() {
  useCrumb(null);
  const { bootstrap, refresh, selectAccount } = useAds();
  const { t } = useAdsT();
  const navigate = useNavigate();
  const access = bootstrap?.access;
  const pages = access?.eligible_pages ?? [];
  const [name, setName] = useState('');
  const [type, setType] = useState('INDIVIDUAL_PROFESSIONAL');
  const [pageId, setPageId] = useState(pages[0]?.id ?? '');
  const [country, setCountry] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const code = country.trim().toUpperCase();
      const created = await rpc<{ id: string }>('ads_create_account', {
        p_name: name.trim(), p_advertiser_type: type, p_business_page_id: pageId, p_country_code: code || null, p_currency: 'USD',
      });
      await refresh();
      selectAccount(created.id);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('getStarted.createFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={t('getStarted.title')} description={t('getStarted.description')} />
      <Invitations />
      {!access?.can_create_account ? (
        <Card>
          {!access?.ads_enabled && !access?.is_staff ? (
            <Notice>{t('getStarted.openingGradually')}</Notice>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-ads-text-2">{t('getStarted.needPage')}</p>
              <button type="button" className="ads-btn-primary" data-guide="ads-create-page" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/register-business`)}>
                {t('getStarted.createPage')}
              </button>
            </div>
          )}
        </Card>
      ) : (
        <Card title={t('getStarted.accountCard')}>
          <form className="space-y-5" onSubmit={submit}>
            <Field label={t('getStarted.accountName')} htmlFor="acct-name" hint={t('getStarted.accountNameHint')}>
              <input id="acct-name" className="ads-input" data-guide="ads-account-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required minLength={2} />
            </Field>
            <Field label={t('getStarted.businessType')} htmlFor="acct-type" hint={t('getStarted.businessTypeHint')}>
              <select id="acct-type" className="ads-select" value={type} onChange={(e) => setType(e.target.value)}>
                {Object.entries(ADVERTISER_TYPES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </Field>
            <Field label={t('getStarted.page')} htmlFor="acct-page">
              <select id="acct-page" className="ads-select" value={pageId} onChange={(e) => setPageId(e.target.value)} required>
                {pages.map((page) => <option key={page.id} value={page.id}>{page.name || t('getStarted.untitledPage')}</option>)}
              </select>
            </Field>
            <Field label={t('getStarted.country')} htmlFor="acct-country" hint={t('getStarted.countryHint')}>
              <input id="acct-country" className="ads-input uppercase" value={country} onChange={(e) => setCountry(e.target.value.slice(0, 2))} pattern="[A-Za-z]{2}" />
            </Field>
            <p className="text-sm text-ads-muted">{t('getStarted.currencyNote')}</p>
            <ErrorNote message={error} />
            <button type="submit" className="ads-btn-primary" data-guide="ads-account-create" disabled={busy || !pageId}>{t('getStarted.submit')}</button>
          </form>
        </Card>
      )}
    </div>
  );
}
