import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, CircleAlert, ExternalLink, Loader2, MapPin } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { safeExternalHref } from '../lib/safeUrl';
import { publicSiteUrl } from '../lib/publicSite';
import { cn } from '../lib/utils';
import { mediaSrc } from '../lib/platform';
import { countryName } from '../talentProfile/format';
import {
  fetchStaffDetail,
  signSpecialistDoc,
  fetchStaffQueue,
  reviewVerification,
  revokeVerification,
  setVerificationPolicy,
  verificationErrorKey,
  type StaffQueue,
  type StaffVerificationDetail,
  type VerificationPolicies,
  type VerificationRequestStatus,
  type VerificationStatus,
} from '../lib/specialistVerification';
import { DashCard, DashTabs } from '../dashboard/DashKit';
import '../dashboard/content.css';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import { Switch } from './ui/Switch';

/**
 * The admin's "Verificações" tab — the HIMMIH Business verification review
 * (src/business/pages/Admin.tsx + AdminVerification.tsx), for specialists: the pending requests
 * (oldest first), the latest decisions, the policies, and one request in full with the decision.
 *
 * Administrators and workers holding 'verifications' see it; the database checks that on every
 * call and records every read. Text the specialist wrote is shown as text, and their website is
 * never a live link: a reviewer opens it deliberately, by copying it.
 *
 * Drawn with the dashboard kit: every screen is its own `dash-grid` of cards, so it stands alone
 * inside the console's <main> (the caller adds no wrapper).
 */
const REQUEST_STATUS_KEYS: Record<VerificationRequestStatus, string> = {
  PENDING: 'verifyAdminRequestPending',
  APPROVED: 'verifyAdminRequestApproved',
  REJECTED: 'verifyAdminRequestRejected',
  REVOKED: 'verifyAdminRequestRevoked',
};
const PAGE_STATUS_KEYS: Record<VerificationStatus, string> = {
  UNVERIFIED: 'verifyStatusUnverified',
  PENDING: 'verifyStatusPending',
  VERIFIED: 'verifyStatusVerified',
  REJECTED: 'verifyStatusRejected',
};
const POLICY_LABEL_KEYS: Record<keyof VerificationPolicies, string> = {
  require_registration: 'verifyPolicyRegistration',
  require_website: 'verifyPolicyWebsite',
  require_location: 'verifyPolicyLocation',
};

/** The status chips: orange asks someone to look, green is the seal given, red is a refusal. */
const REQUEST_CHIP: Record<VerificationRequestStatus, string> = {
  PENDING: 'dash-chip dash-chip--accent',
  APPROVED: 'dash-chip dash-chip--good',
  REJECTED: 'dash-chip dash-chip--bad',
  REVOKED: 'dash-chip dash-chip--bad',
};
const PAGE_CHIP: Record<VerificationStatus, string> = {
  UNVERIFIED: 'dash-chip',
  PENDING: 'dash-chip dash-chip--accent',
  VERIFIED: 'dash-chip dash-chip--good',
  REJECTED: 'dash-chip dash-chip--bad',
};

function useDates() {
  const { language } = useLanguage();
  const locale = language === 'pt' ? 'pt-PT' : language;
  return {
    locale,
    date: (v: string | null | undefined) => (v ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(v)) : '—'),
    dateTime: (v: string | null | undefined) => (v ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v)) : '—'),
  };
}

/** A refused read, in red, with the way to try again. */
function LoadError({ message, onRetry }: { message: string; onRetry(): void }) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-semibold text-error">
      <CircleAlert size={16} className="shrink-0" aria-hidden="true" />
      <p className="min-w-[12rem] flex-1">{message}</p>
      <button type="button" className="dash-btn" onClick={onRetry}>{t('retry') || 'Tentar novamente'}</button>
    </div>
  );
}

export function AdminSpecialistVerifications() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('verification');
  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('verification', id); else next.delete('verification');
    setParams(next);
  };
  return selected
    ? <VerificationReview id={selected} onBack={() => open(null)} />
    : <VerificationQueue onOpen={open} />;
}

function VerificationQueue({ onOpen }: { onOpen(id: string): void }) {
  const { t } = useLanguage();
  const { locale, dateTime } = useDates();
  const [section, setSection] = useState<'pending' | 'decided' | 'policies'>('pending');
  const queue = useQuery({ ...sensitiveQueryOptions(), queryKey: queryKeys.specialistVerification.queue(), queryFn: fetchStaffQueue });

  if (queue.isLoading) {
    return (
      <div className="dash-grid" aria-hidden="true">
        <div className="dash-skeleton dash-span-12" style={{ height: 44 }} />
        <div className="dash-skeleton dash-span-12" style={{ height: 300 }} />
      </div>
    );
  }
  if (queue.isError || !queue.data) {
    return (
      <div className="dash-grid">
        <DashCard span={12} title={t('tabVerifications') || 'Verificações'}>
          <LoadError message={t(verificationErrorKey(queue.error))} onRetry={() => void queue.refetch()} />
        </DashCard>
      </div>
    );
  }
  const data: StaffQueue = queue.data;
  const tabs = [
    { id: 'pending' as const, label: t('verifyAdminPending') || 'Pedidos', count: data.pending.length },
    { id: 'decided' as const, label: t('verifyAdminDecided') || 'Decididos', count: 0 },
    { id: 'policies' as const, label: t('verifyAdminPolicies') || 'Políticas', count: 0 },
  ];

  return (
    <div className="dash-grid">
      {/* One section at a time; what waits for a decision is counted on its pill. */}
      <div className="dash-span-12">
        <DashTabs label={t('tabVerifications') || 'Verificações'} role="tablist">
          {tabs.map((tab) => (
            <button key={tab.id} type="button" role="tab" className="dash-tab" aria-selected={section === tab.id} onClick={() => setSection(tab.id)}>
              {tab.label}
              {tab.count > 0 && <span className="dash-nav-count">{tab.count}</span>}
            </button>
          ))}
        </DashTabs>
      </div>

      {section === 'pending' && (
        <DashCard span={12} index={1} title={t('verifyAdminPending') || 'Pedidos'}>
          {data.pending.length === 0 ? (
            <p className="dash-empty">{t('verifyAdminQueueEmpty') || 'Sem pedidos em espera.'}</p>
          ) : (
            <ul className="dash-rows">
              {data.pending.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => onOpen(item.id)} className="dash-row w-full text-left">
                    <Avatar src={item.logo_url} alt="" className="dash-photo" />
                    <span className="dash-row-main">
                      <span className="dash-row-title">{item.business_name || '—'}</span>
                      <span className="dash-row-desc">
                        {item.legal_name} · {countryName(locale, item.country_code)} · {dateTime(item.created_at)}{item.submitted_by ? ` · ${item.submitted_by}` : ''}
                      </span>
                    </span>
                    <span className="dash-chip dash-chip--accent">
                      {t('verifyAdminReview') || 'Analisar'}<ChevronRight size={12} aria-hidden="true" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DashCard>
      )}

      {section === 'decided' && (
        <DashCard span={12} index={1} title={t('verifyAdminDecided') || 'Decididos'}>
          {data.decided.length === 0 ? (
            <p className="dash-empty">{t('verifyAdminDecidedEmpty') || 'Ainda não há decisões.'}</p>
          ) : (
            <ul className="dash-rows">
              {data.decided.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => onOpen(item.id)} className="dash-row w-full text-left">
                    <Avatar src={item.logo_url} alt="" className="dash-photo" />
                    <span className="dash-row-main">
                      <span className="dash-row-title flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{item.business_name || '—'}</span>
                        {item.status === 'APPROVED' && <VerifiedBadge size={14} />}
                      </span>
                      <span className="dash-row-desc">
                        {countryName(locale, item.country_code)} · {dateTime(item.decided_at)}
                      </span>
                    </span>
                    <span className={REQUEST_CHIP[item.status]}>{t(REQUEST_STATUS_KEYS[item.status])}</span>
                    <ChevronRight size={14} className="dash-muted-text shrink-0" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DashCard>
      )}

      {section === 'policies' && <PolicyList policies={data.policies} canChange={data.can_change_policies} />}
    </div>
  );
}

function PolicyList({ policies, canChange }: { policies: VerificationPolicies; canChange: boolean }) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<keyof VerificationPolicies | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(key: keyof VerificationPolicies) {
    setBusy(key);
    setError(null);
    try {
      const next = await setVerificationPolicy(key, !policies[key]);
      queryClient.setQueryData<StaffQueue>(queryKeys.specialistVerification.queue(), (old) => (old ? { ...old, policies: next } : old));
    } catch (err) {
      setError(t(verificationErrorKey(err)));
    } finally {
      setBusy(null);
    }
  }

  return (
    <DashCard span={12} index={1} title={t('verifyAdminPolicies') || 'Políticas'}
      description={t('verifyAdminPoliciesDesc') || 'O que um especialista tem de enviar para pedir a verificação.'}>
      <ul className="dash-rows">
        {(Object.keys(POLICY_LABEL_KEYS) as Array<keyof VerificationPolicies>).map((key) => (
          <li key={key} className="dash-row">
            <span className="dash-row-main">
              <span className="dash-row-title dc-wrap">{t(POLICY_LABEL_KEYS[key])}</span>
            </span>
            <span className="dash-row-actions dash-switch">
              {busy === key && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              <span className="dash-row-meta">
                {policies[key] ? t('verifyAdminOn') : t('verifyAdminOff')}
              </span>
              <Switch
                checked={policies[key]}
                label={t(POLICY_LABEL_KEYS[key])}
                disabled={!canChange || busy !== null}
                onChange={() => void toggle(key)}
              />
            </span>
          </li>
        ))}
      </ul>
      {error
        ? <p role="alert" className="text-sm font-semibold text-error">{error}</p>
        : !canChange && <p className="dash-card-desc">{t('verifyAdminPoliciesAdminOnly') || 'Só administradores alteram as políticas.'}</p>}
    </DashCard>
  );
}

/** One fact of a request: its name over its value (a row of the card's list). */
function SpecialistDocPreview({ label, fileKey }: { label: string; fileKey: string | null | undefined }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (!fileKey) return;
    void signSpecialistDoc(fileKey).then((signed) => {
      if (live) setUrl(signed);
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fileKey]);
  if (!fileKey) return null;
  return (
    <Row name={label}>
      {url ? <img src={mediaSrc(url)} alt="" className="dash-thumb" /> : '…'}
    </Row>
  );
}

function Row({ name, children, mono = false }: { name: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <li className="dash-row dc-fact">
      <span className="dash-row-main">
        <span className="dash-row-desc">{name}</span>
        <span className={cn('dc-fact-value', mono && 'font-mono')}>{children || '—'}</span>
      </span>
    </li>
  );
}

function VerificationReview({ id, onBack }: { id: string; onBack(): void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const { locale, date, dateTime } = useDates();
  const detail = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.specialistVerification.detail(id),
    queryFn: () => fetchStaffDetail(id),
  });
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const back = (
    <div className="dash-span-12">
      <button type="button" className="dash-btn" onClick={onBack}>
        <ArrowLeft size={15} aria-hidden="true" />
        {t('tabVerifications') || 'Verificações'}
      </button>
    </div>
  );

  if (detail.isLoading) {
    return (
      <div className="dash-grid" aria-hidden="true">
        {back}
        <div className="dash-skeleton dash-span-12" style={{ height: 96 }} />
        <div className="dash-skeleton dash-span-6" style={{ height: 288 }} />
        <div className="dash-skeleton dash-span-6" style={{ height: 288 }} />
      </div>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <div className="dash-grid">
        {back}
        <DashCard span={12}>
          <LoadError message={t(verificationErrorKey(detail.error))} onRetry={() => void detail.refetch()} />
        </DashCard>
      </div>
    );
  }

  const { verification: ver, page, owner, location, history }: StaffVerificationDetail = detail.data;
  const coord = (n: number) => n.toFixed(6);
  const mapHref = location
    ? safeExternalHref(`https://www.openstreetmap.org/?mlat=${coord(location.latitude)}&mlon=${coord(location.longitude)}#map=17/${coord(location.latitude)}/${coord(location.longitude)}`)
    : undefined;

  async function settle(run: () => Promise<void>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await run();
      addToast(done, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.specialistVerification.all }),
        // The badge shows on the specialist's own pages and cards.
        queryClient.invalidateQueries({ queryKey: queryKeys.business.verification(page.id) }),
      ]);
    } catch (err) {
      setError(t(verificationErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  function decide(approve: boolean) {
    if (!approve && note.trim().length < 3) {
      setError(t('verifyErrNoteRequired'));
      return;
    }
    void settle(() => reviewVerification(ver.id, approve, note),
      approve ? t('verifyAdminApproved') || 'Página verificada.' : t('verifyAdminRejected') || 'Pedido não aprovado.');
  }

  function revoke() {
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError(t('verifyErrReasonRequired'));
      return;
    }
    if (!confirm(t('verifyAdminRevokeConfirm') || 'Retirar a verificação desta página? O especialista é avisado com o motivo.')) return;
    void settle(() => revokeVerification(ver.id, trimmed), t('verifyAdminRevoked') || 'Verificação retirada.');
  }

  return (
    <div className="dash-grid">
      {back}

      <DashCard span={12} index={1}>
        <div className="dc-hero">
          <Avatar src={page.logo_url} alt="" className="dash-thumb" />
          <div className="dc-hero-main">
            <h2 className="dash-card-title dc-hero-name flex min-w-0 items-center gap-1.5">
              <span className="truncate">{page.name || '—'}</span>
              {page.is_verified && <VerifiedBadge size={16} label={t('verified') || 'Verificado'} />}
            </h2>
            <p className="dash-card-desc">{ver.legal_name} · {countryName(locale, ver.country_code)}</p>
          </div>
          <span className={PAGE_CHIP[page.verification_status]}>{t(PAGE_STATUS_KEYS[page.verification_status])}</span>
        </div>
      </DashCard>

      <DashCard span={6} index={2} title={t('verifyAdminSectionRequest') || 'Pedido de verificação'}>
        <ul className="dash-rows">
          <Row name={t('verifyAdminRequestStatus') || 'Estado do pedido'}>{t(REQUEST_STATUS_KEYS[ver.status])}</Row>
          <Row name={t('verifyLegalName') || 'Nome legal'}>{ver.legal_name}</Row>
          <Row name={t('verifyCountry') || 'País do NIF'}>{countryName(locale, ver.country_code)}</Row>
          <Row name={t('verifyTaxId') || 'NIF'} mono>{ver.tax_id}</Row>
          <Row name={t('verifyRegistration') || 'Registo profissional'}>{ver.registration_number}</Row>
          {/* Shown as text, never as a link. */}
          <Row name={t('verifyWebsite') || 'Site'}>{ver.website_url}</Row>
          <SpecialistDocPreview label={t('verifyDocId') || 'Documento de identidade'} fileKey={ver.id_document_key} />
          <SpecialistDocPreview label={t('verifyDocSelfie') || 'Selfie'} fileKey={ver.selfie_key} />
          <SpecialistDocPreview label={t('verifyDocProfession') || 'Prova da profissão'} fileKey={ver.profession_key} />
          <Row name={t('verifyAdminSubmitted') || 'Enviado'}>{dateTime(ver.created_at)}{ver.submitted_by?.full_name ? ` · ${ver.submitted_by.full_name}` : ''}</Row>
          {ver.reviewed_at && <Row name={t('verifyAdminReviewedAt') || 'Analisado'}>{dateTime(ver.reviewed_at)}{ver.reviewed_by ? ` · ${ver.reviewed_by}` : ''}</Row>}
          {ver.review_note && <Row name={t('verifyAdminNote') || 'Nota para o especialista'}><span className="whitespace-pre-line">{ver.review_note}</span></Row>}
          {ver.revoked_at && <Row name={t('verifyAdminRevokedAt') || 'Retirada'}>{dateTime(ver.revoked_at)}{ver.revoked_by ? ` · ${ver.revoked_by}` : ''}{ver.revoke_reason ? ` — ${ver.revoke_reason}` : ''}</Row>}
        </ul>
      </DashCard>

      <DashCard span={6} index={3} title={t('verifyAdminSectionPage') || 'Página do especialista'}>
        <ul className="dash-rows">
          <Row name={t('category') || 'Categoria'}>{page.categories.map((c) => t(c) || c).join(', ')}</Row>
          <Row name={t('address') || 'Morada'}>{page.address}</Row>
          <Row name={t('email') || 'E-mail'}>{page.email}</Row>
          <Row name={t('phone') || 'Telefone'}>{page.phone}</Row>
          <Row name={t('status') || 'Estado'}>{t(page.status) || page.status}</Row>
          <Row name={t('memberSince') || 'Criada em'}>{date(page.created_at)}</Row>
          <Row name={t('publicIdLabel') || 'ID público'} mono>{page.public_id}</Row>
        </ul>
        {page.bio && <p className="dc-body dc-divided">{page.bio}</p>}
      </DashCard>

      <DashCard span={6} index={4} title={t('verifyAdminSectionOwner') || 'Conta do dono'}>
        {!owner ? <p className="dash-empty">—</p> : (
          <>
            <div className="flex items-center gap-3">
              <Avatar src={owner.avatar_url} alt="" className="dash-thumb" />
              <div className="dash-min0 flex flex-col gap-0.5">
                <p className="dash-row-title">{owner.full_name || '—'}</p>
                {owner.username && <p className="dash-row-desc">@{owner.username}</p>}
                {owner.blocked && <p role="alert" className="text-xs font-semibold text-error">{t('verifyAdminAccountBlocked') || 'Esta conta está bloqueada no HIMMIH TRIP.'}</p>}
              </div>
            </div>
            <ul className="dash-rows">
              <Row name={t('email') || 'E-mail'}>{owner.email}</Row>
              <Row name={t('verifyAdminAccountSince') || 'Conta HIMMIH TRIP desde'}>{date(owner.account_created_at)}</Row>
              <Row name={t('verifyAdminAccountPlace') || 'Local no perfil'}>{[owner.city, owner.country].filter(Boolean).join(', ')}</Row>
              <Row name={t('verifyAdminPagesCreated') || 'Páginas criadas'}>{String(owner.pages_created)}</Row>
            </ul>
            <div className="dash-actions">
              <a href={safeExternalHref(publicSiteUrl(`/profile/${owner.id}`))} target="_blank" rel="noopener noreferrer" className="dash-btn">
                {t('verifyAdminViewProfile') || 'Perfil HIMMIH TRIP'}<ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>
          </>
        )}
      </DashCard>

      <DashCard span={6} index={5} title={t('verifyAdminSectionLocation') || 'Onde foi feito o pedido'}>
        {!location ? (
          <p className="dash-empty">{t('verifyAdminNoLocation') || 'Sem localização: o pedido foi enviado sem ela, com a política desligada.'}</p>
        ) : (
          <>
            <ul className="dash-rows">
              <Row name={t('verifyAdminCoordinates') || 'Coordenadas GPS'} mono>{coord(location.latitude)}, {coord(location.longitude)}</Row>
              <Row name={t('verifyAdminAccuracy') || 'Precisão'}>
                {location.accuracy_m != null ? (t('verifyAdminAccuracyValue') || 'cerca de {meters} m').replace('{meters}', String(Math.max(1, Math.round(location.accuracy_m)))) : '—'}
              </Row>
              <Row name={t('verifyAdminLocatedAt') || 'Obtida em'}>{dateTime(location.located_at)}</Row>
            </ul>
            {mapHref && (
              <div className="dash-actions">
                <a href={safeExternalHref(mapHref)} target="_blank" rel="noopener noreferrer" className="dash-btn">
                  <MapPin size={14} aria-hidden="true" />{t('verifyAdminOpenMap') || 'Abrir no mapa'}<ExternalLink size={14} aria-hidden="true" />
                </a>
              </div>
            )}
            <p className="dash-card-desc">{t('verifyAdminLocationPrivacy') || 'Visto apenas pela equipa HIMMIH TRIP. Use-o para confirmar o especialista e nunca o partilhe.'}</p>
          </>
        )}
      </DashCard>

      <DashCard span={12} index={6} title={t('verifyAdminSectionHistory') || 'Pedidos anteriores'}>
        {history.length === 0 ? (
          <p className="dash-empty">{t('verifyAdminFirstRequest') || 'É o primeiro pedido desta página.'}</p>
        ) : (
          <ul className="dash-rows">
            {history.map((item) => (
              <li key={item.id} className="dash-row" style={{ alignItems: 'flex-start' }}>
                <span className="dash-row-main" style={{ gap: 6 }}>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={REQUEST_CHIP[item.status]}>{t(REQUEST_STATUS_KEYS[item.status])}</span>
                    <span className="dash-row-desc">{date(item.created_at)}</span>
                  </span>
                  {item.review_note && <span className="dc-note">{item.review_note}</span>}
                  {item.revoke_reason && <span className="dc-note">{item.revoke_reason}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DashCard>

      {ver.status === 'PENDING' && (
        <DashCard span={12} index={7} title={t('verifyAdminDecision') || 'Decisão'}>
          <div className="dc-field">
            <label htmlFor="verification-note" className="dc-label">{t('verifyAdminNote') || 'Nota para o especialista'}</label>
            <textarea id="verification-note" className="dash-textarea" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
            <p className="dash-card-desc">{t('verifyAdminNoteHint') || 'Mostrada ao especialista. Obrigatória para não aprovar.'}</p>
          </div>
          {error && <p role="alert" className="text-sm font-semibold text-error">{error}</p>}
          <div className="dash-actions justify-end">
            <button type="button" className="dash-btn" disabled={busy} onClick={() => decide(false)}>{t('verifyAdminReject') || 'Não aprovar'}</button>
            <button type="button" className="dash-btn dash-btn--ink" disabled={busy} onClick={() => decide(true)}>
              {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{t('verifyAdminApprove') || 'Aprovar'}
            </button>
          </div>
        </DashCard>
      )}

      {ver.status === 'APPROVED' && page.is_verified && (
        <DashCard span={12} index={7} title={t('verifyAdminRevokeTitle') || 'Retirar a verificação'}
          description={t('verifyAdminRevokeDesc') || 'Por exemplo, uma cédula caducada ou uma página que mudou de dono. O selo desaparece e o especialista é avisado com o motivo.'}>
          <div className="dc-field">
            <label htmlFor="verification-revoke" className="dc-label">{t('verifyAdminRevokeReason') || 'Motivo'}</label>
            <textarea id="verification-revoke" className="dash-textarea" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {error && <p role="alert" className="text-sm font-semibold text-error">{error}</p>}
          <div className="dash-actions justify-end">
            <button type="button" className="dash-btn" disabled={busy} onClick={revoke}>
              {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{t('verifyAdminRevokeAction') || 'Retirar verificação'}
            </button>
          </div>
        </DashCard>
      )}

      {ver.status !== 'PENDING' && !(ver.status === 'APPROVED' && page.is_verified) && (
        <div className="dash-span-12">
          <p className="dash-card-desc">
            {(t('verifyAdminAlreadyDecided') || 'Este pedido já foi decidido. A página está agora: {status}.').replace('{status}', t(PAGE_STATUS_KEYS[page.verification_status]))}
          </p>
        </div>
      )}
    </div>
  );
}

export default AdminSpecialistVerifications;
