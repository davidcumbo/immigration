import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ExternalLink, MapPin, MessageCircle, UserRound } from 'lucide-react';
import { useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Avatar, Card, ErrorNote, Field, Notice, PageHeader, Spinner, VerificationBadge } from '../ui';
import { countryName, formatDate, formatDateTime, orgTypeLabel, roleLabel, verificationLabel } from '../format';
import { useBusinessT } from '../i18n';
import { himmihMessageHref, himmihProfileHref } from '../himmih';
import { safeExternalHref } from '../../lib/safeUrl';

interface Person { id: string; full_name: string | null; username: string | null; avatar_url: string | null }

interface VerificationDetail {
  verification: {
    id: string; status: string; legal_name: string; registration_number: string | null; website_url: string | null;
    country_code: string; created_at: string; reviewed_at: string | null; review_note: string | null;
    submitted_by: Person | null; reviewed_by: string | null;
  };
  organization: {
    id: string; name: string; legal_name: string; org_type: string; industry: string | null; size_band: string | null;
    country_code: string; city: string | null; website_url: string | null; description: string | null;
    status: string; verification_status: string; created_at: string; updated_at: string;
    tax_id: { country_code: string; tax_id: string } | null;
    page: { id: string; name: string | null; logo_url: string | null } | null;
    members_count: number;
    members: Array<Person & { user_id: string; role: string; created_at: string }>;
  };
  creator: (Person & {
    email: string | null; account_created_at: string | null; country: string | null; city: string | null;
    blocked: boolean; organizations_created: number;
  }) | null;
  location: {
    latitude: number; longitude: number; accuracy_m: number | null; located_at: string | null;
    network_country: string | null; network_city: string | null; recorded_at: string;
  } | null;
  history: Array<{ id: string; status: string; created_at: string; reviewed_at: string | null; review_note: string | null }>;
}

const coord = (value: number) => value.toFixed(6);

/**
 * One verification request, in full, for HIMMIH staff: the organization, the account that created
 * it and where it was created. The database checks staff access and records every view. Text
 * written by the organization is shown as text; its website is never a live link.
 */
export function AdminVerification() {
  const { id } = useParams();
  const { t } = useBusinessT();
  const navigate = useNavigate();
  const result = useRpc<VerificationDetail>('business_admin_verification_detail', id ? { p_verification_id: id } : null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean) {
    if (!result.data) return;
    if (!approve && note.trim().length < 3) {
      setError(t('admin.noteNeeded'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await rpc('business_admin_review_verification', { p_verification_id: result.data.verification.id, p_approve: approve, p_note: note.trim() || null });
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
      setBusy(false);
    }
  }

  const back = <Link to="/admin" className="hover:underline">{t('nav.admin')}</Link>;
  if (result.error) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader eyebrow={back} title={t('admin.reviewTitle')} />
        <ErrorNote message={result.error} onRetry={result.reload} />
      </div>
    );
  }
  const data = result.data;
  if (!data) return <Spinner />;
  const { verification: ver, organization: org, creator, location } = data;
  const logo = org.page?.logo_url ?? creator?.avatar_url ?? null;
  const mapHref = location
    ? safeExternalHref(`https://www.openstreetmap.org/?mlat=${coord(location.latitude)}&mlon=${coord(location.longitude)}#map=17/${coord(location.latitude)}/${coord(location.longitude)}`)
    : undefined;
  const messageHref = himmihMessageHref(creator?.id);
  const profileHref = himmihProfileHref(creator?.id);
  const networkElsewhere = location?.network_country && location.network_country !== org.country_code;

  return (
    <div className="flex flex-col gap-5" data-testid="business-admin-verification">
      <PageHeader eyebrow={back} title={org.name} description={`${org.legal_name} · ${orgTypeLabel(org.org_type)} · ${countryName(org.country_code)}`}
        actions={<VerificationBadge status={org.verification_status} />} />

      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={org.name} url={logo} size={64} />
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold text-biz-text">{org.name}</p>
            <p className="text-sm text-biz-text-2">{t('admin.createdOn', { date: formatDateTime(org.created_at) })}</p>
            <p className="text-xs text-biz-muted">{org.page ? t('admin.logoFromPage', { name: org.page.name ?? '—' }) : t('admin.logoFromAccount')}</p>
          </div>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('admin.section.organization')}>
          <dl className="biz-dl">
            <dt>{t('form.name')}</dt><dd>{org.name}</dd>
            <dt>{t('form.legalName')}</dt><dd>{org.legal_name}</dd>
            <dt>{t('form.type')}</dt><dd>{orgTypeLabel(org.org_type)}</dd>
            <dt>{t('form.country')}</dt><dd>{countryName(org.country_code)}</dd>
            <dt>{t('form.city')}</dt><dd>{org.city ?? '—'}</dd>
            <dt>{t('form.taxId')}</dt><dd className="font-mono">{org.tax_id?.tax_id ?? '—'}</dd>
            <dt>{t('form.industry')}</dt><dd>{org.industry ?? '—'}</dd>
            <dt>{t('form.size')}</dt><dd>{org.size_band ?? '—'}</dd>
            {/* Shown as text, never as a link: a reviewer opens it deliberately, by copying it. */}
            <dt>{t('form.website')}</dt><dd className="break-all">{org.website_url ?? '—'}</dd>
            <dt>{t('admin.createdAt')}</dt><dd>{formatDateTime(org.created_at)}</dd>
            <dt>{t('admin.orgStatus')}</dt><dd>{t(`admin.status.${org.status}`)}</dd>
          </dl>
          {org.description && <p className="mt-3 whitespace-pre-line text-sm text-biz-text-2">{org.description}</p>}
        </Card>

        <Card title={t('admin.section.request')}>
          <dl className="biz-dl">
            <dt>{t('admin.requestStatus')}</dt><dd>{t(`admin.request.${ver.status}`)}</dd>
            <dt>{t('form.legalName')}</dt><dd>{ver.legal_name}</dd>
            <dt>{t('verify.registration')}</dt><dd>{ver.registration_number ?? '—'}</dd>
            <dt>{t('form.website')}</dt><dd className="break-all">{ver.website_url ?? '—'}</dd>
            <dt>{t('admin.submitted')}</dt><dd>{formatDateTime(ver.created_at)}{ver.submitted_by?.full_name ? ` · ${ver.submitted_by.full_name}` : ''}</dd>
            {ver.reviewed_at && <><dt>{t('admin.reviewedAt')}</dt><dd>{formatDateTime(ver.reviewed_at)}{ver.reviewed_by ? ` · ${ver.reviewed_by}` : ''}</dd></>}
            {ver.review_note && <><dt>{t('admin.note')}</dt><dd className="whitespace-pre-line">{ver.review_note}</dd></>}
          </dl>
        </Card>

        <Card title={t('admin.section.creator')}>
          {!creator ? <p className="text-sm text-biz-muted">—</p> : (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <Avatar name={creator.full_name} url={creator.avatar_url} size={56} />
                <div className="min-w-0">
                  <p className="truncate font-bold text-biz-text">{creator.full_name || t('members.unnamed')}</p>
                  {creator.username && <p className="truncate text-sm text-biz-text-2">@{creator.username}</p>}
                  {creator.blocked && <p className="text-xs font-bold text-biz-text">{t('admin.accountBlocked')}</p>}
                </div>
              </div>
              <dl className="biz-dl">
                <dt>{t('admin.email')}</dt><dd className="break-all">{creator.email ?? '—'}</dd>
                <dt>{t('admin.accountSince')}</dt><dd>{formatDate(creator.account_created_at)}</dd>
                <dt>{t('admin.accountPlace')}</dt><dd>{[creator.city, creator.country].filter(Boolean).join(', ') || '—'}</dd>
                <dt>{t('admin.organizationsCreated')}</dt><dd>{creator.organizations_created}</dd>
              </dl>
              <div className="flex flex-wrap gap-2">
                {messageHref && (
                  <a href={safeExternalHref(messageHref)} target="_blank" rel="noopener noreferrer" className="biz-btn-primary">
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />{t('admin.sendMessage')}
                  </a>
                )}
                {profileHref && (
                  <a href={safeExternalHref(profileHref)} target="_blank" rel="noopener noreferrer" className="biz-btn">
                    <UserRound className="h-4 w-4" aria-hidden="true" />{t('admin.viewProfile')}
                  </a>
                )}
              </div>
            </div>
          )}
        </Card>

        <Card title={t('admin.section.location')}>
          {!location ? <p className="text-sm text-biz-muted">{t('admin.noLocation')}</p> : (
            <div className="flex flex-col gap-3">
              <dl className="biz-dl">
                <dt>{t('admin.coordinates')}</dt><dd className="font-mono">{coord(location.latitude)}, {coord(location.longitude)}</dd>
                <dt>{t('admin.accuracy')}</dt><dd>{location.accuracy_m != null ? t('admin.accuracyValue', { meters: Math.max(1, Math.round(location.accuracy_m)) }) : '—'}</dd>
                <dt>{t('admin.locatedAt')}</dt><dd>{formatDateTime(location.located_at ?? location.recorded_at)}</dd>
                <dt>{t('admin.network')}</dt><dd>{[location.network_city, location.network_country ? countryName(location.network_country) : null].filter(Boolean).join(', ') || '—'}</dd>
              </dl>
              {networkElsewhere && (
                <Notice>{t('admin.networkElsewhere', { network: countryName(location.network_country), country: countryName(org.country_code) })}</Notice>
              )}
              {mapHref && (
                <a href={safeExternalHref(mapHref)} target="_blank" rel="noopener noreferrer" className="biz-btn self-start">
                  <MapPin className="h-4 w-4" aria-hidden="true" />{t('admin.openMap')}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
              <p className="text-xs text-biz-muted">{t('admin.locationPrivacy')}</p>
            </div>
          )}
        </Card>

        <Card title={t('admin.section.members', { count: org.members_count })} flush>
          <ul className="divide-y divide-biz-border">
            {org.members.map((member) => (
              <li key={member.user_id} className="flex items-center gap-3 px-4 py-2.5">
                <Avatar name={member.full_name} url={member.avatar_url} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-biz-text">{member.full_name || t('members.unnamed')}</p>
                  <p className="truncate text-xs text-biz-muted">{roleLabel(member.role)} · {formatDate(member.created_at)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={t('admin.section.history')}>
          {data.history.length === 0 ? <p className="text-sm text-biz-muted">{t('admin.firstRequest')}</p> : (
            <ul className="flex flex-col gap-2">
              {data.history.map((item) => (
                <li key={item.id} className="text-sm">
                  <span className="font-semibold text-biz-text">{t(`admin.request.${item.status}`)}</span>
                  <span className="text-biz-muted"> · {formatDate(item.created_at)}</span>
                  {item.review_note && <p className="whitespace-pre-line text-xs text-biz-text-2">{item.review_note}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {ver.status === 'PENDING' ? (
        <Card title={t('admin.decision')}>
          <Field label={t('admin.note')} htmlFor="biz-review-note" hint={t('admin.noteHint')}>
            <textarea id="biz-review-note" className="biz-textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </Field>
          <div className="mt-3 flex flex-col gap-3">
            <ErrorNote message={error} />
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="biz-btn" disabled={busy} onClick={() => void decide(false)}>{t('admin.reject')}</button>
              <button type="button" className="biz-btn-primary" disabled={busy} onClick={() => void decide(true)}>{t('admin.approve')}</button>
            </div>
          </div>
        </Card>
      ) : (
        <Notice>{t('admin.alreadyDecided', { status: verificationLabel(org.verification_status) })}</Notice>
      )}
    </div>
  );
}
