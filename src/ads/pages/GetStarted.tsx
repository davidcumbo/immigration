import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAds } from '../AdsContext';
import { rpc } from '../api';
import { ADVERTISER_TYPES, ROLE_LABELS, formatDate } from '../format';
import { Card, ErrorNote, Field, Notice, PageHeader } from '../ui';
import { useCrumb } from '../AdsManagerShell';
import { navigateToTrustedOrigin, socialOrigin } from '../../lib/adsHandoff';

export function Invitations() {
  const { bootstrap, refresh, selectAccount } = useAds();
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
      setError(err instanceof Error ? err.message : 'Could not respond.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title="Invitations" className="mb-4">
      <ErrorNote message={error} />
      <ul className="divide-y divide-ads-border">
        {invitations.map((invitation) => (
          <li key={invitation.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold text-ads-text">{invitation.account_name}</p>
              <p className="text-sm text-ads-muted">
                {ROLE_LABELS[invitation.role] ?? invitation.role}
                {invitation.invited_by ? ` · invited by ${invitation.invited_by}` : ''} · expires {formatDate(invitation.expires_at)}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" className="ads-btn-primary" disabled={busy === invitation.id} onClick={() => respond(invitation.id, true)}>Accept</button>
              <button type="button" className="ads-btn" disabled={busy === invitation.id} onClick={() => respond(invitation.id, false)}>Decline</button>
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
        p_name: name.trim(), p_advertiser_type: type, p_business_page_id: pageId, p_country_code: code || null, p_currency: 'EUR',
      });
      await refresh();
      selectAccount(created.id);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the account.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Set up HIMMIH Ads" description="Create an advertiser account for one of your HIMMIH pages. Your HIMMIH identity stays the same." />
      <Invitations />
      {!access?.can_create_account ? (
        <Card>
          {!access?.ads_enabled && !access?.is_staff ? (
            <Notice>HIMMIH Ads is opening gradually. We will let professionals know as soon as advertising is available for their account.</Notice>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-ads-text-2">Ads Manager is available to HIMMIH professional pages. Create a professional page on HIMMIH first, then come back here.</p>
              <button type="button" className="ads-btn-primary" onClick={() => navigateToTrustedOrigin(`${socialOrigin()}/register-business`)}>
                Create a HIMMIH page
              </button>
            </div>
          )}
        </Card>
      ) : (
        <Card title="Advertiser account">
          <form className="space-y-5" onSubmit={submit}>
            <Field label="Account name" htmlFor="acct-name" hint="Shown on your ads as the advertiser.">
              <input id="acct-name" className="ads-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required minLength={2} />
            </Field>
            <Field label="Business type" htmlFor="acct-type" hint="Immigration, education, insurance, financial and accommodation advertisers need business verification before ads go live.">
              <select id="acct-type" className="ads-select" value={type} onChange={(e) => setType(e.target.value)}>
                {Object.entries(ADVERTISER_TYPES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </Field>
            <Field label="HIMMIH page" htmlFor="acct-page">
              <select id="acct-page" className="ads-select" value={pageId} onChange={(e) => setPageId(e.target.value)} required>
                {pages.map((page) => <option key={page.id} value={page.id}>{page.name || 'Untitled page'}</option>)}
              </select>
            </Field>
            <Field label="Country (optional)" htmlFor="acct-country" hint="Two-letter code, e.g. PT.">
              <input id="acct-country" className="ads-input uppercase" value={country} onChange={(e) => setCountry(e.target.value.slice(0, 2))} pattern="[A-Za-z]{2}" />
            </Field>
            <p className="text-sm text-ads-muted">Billing currency: EUR. Payments are prepaid; campaigns never spend more than your balance.</p>
            <ErrorNote message={error} />
            <button type="submit" className="ads-btn-primary" disabled={busy || !pageId}>Create advertiser account</button>
          </form>
        </Card>
      )}
    </div>
  );
}
