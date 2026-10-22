import React, { useState } from 'react';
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
import { countryName } from '../talentProfile/format';
import {
  fetchStaffDetail,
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

const card = 'bg-background border border-border rounded-sm overflow-hidden';
const cardHead = 'p-6 border-b border-border';
const fieldLabel = 'text-xs font-semibold text-muted-foreground';
const fieldValue = 'text-xs text-foreground mt-1 break-words';

function useDates() {
  const { language } = useLanguage();
  const locale = language === 'pt' ? 'pt-PT' : language;
  return {
    locale,
    date: (v: string | null | undefined) => (v ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(v)) : '—'),
    dateTime: (v: string | null | undefined) => (v ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v)) : '—'),
  };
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
      <div className={card} aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="p-6 border-b border-border last:border-b-0 flex items-center gap-4">
            <div className="h-10 w-10 rounded-sm bg-surface-2 animate-pulse" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-48 bg-surface-2 animate-pulse rounded-sm" />
              <div className="h-3 w-72 max-w-full bg-surface-2 animate-pulse rounded-sm" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (queue.isError || !queue.data) {
    return (
      <div role="alert" className={cn(card, 'p-6 flex flex-wrap items-center gap-3')}>
        <CircleAlert size={16} className="text-error shrink-0" aria-hidden="true" />
        <p className="text-sm font-semibold text-error flex-1">{t(verificationErrorKey(queue.error))}</p>
        <button type="button" onClick={() => void queue.refetch()} className="ui-pill">{t('retry') || 'Tentar novamente'}</button>
      </div>
    );
  }
  const data: StaffQueue = queue.data;
  const tabs = [
    { id: 'pending' as const, label: `${t('verifyAdminPending') || 'Pedidos'} (${data.pending.length})` },
    { id: 'decided' as const, label: t('verifyAdminDecided') || 'Decididos' },
    { id: 'policies' as const, label: t('verifyAdminPolicies') || 'Políticas' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('tabVerifications') || 'Verificações'}>
        {tabs.map((tab) => (
          <button key={tab.id} type="button" role="tab" aria-selected={section === tab.id}
            onClick={() => setSection(tab.id)}
            className={cn('ui-pill', section === tab.id && 'ui-pill--primary')}>
            {tab.label}
          </button>
        ))}
      </div>

      {section === 'pending' && (
        <div className={card}>
          {data.pending.length === 0 ? (
            <p className="p-8 text-center text-xs text-muted-foreground">{t('verifyAdminQueueEmpty') || 'Sem pedidos em espera.'}</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.pending.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => onOpen(item.id)}
                    className="w-full p-4 sm:p-6 flex items-center gap-4 text-left hover:bg-white/[0.02] transition-colors group">
                    <Avatar src={item.logo_url} alt="" className="w-10 h-10 rounded-sm border border-border shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-foreground truncate">{item.business_name || '—'}</span>
                      <span className="block text-xs text-muted-foreground truncate mt-0.5">
                        {item.legal_name} · {countryName(locale, item.country_code)} · {dateTime(item.created_at)}{item.submitted_by ? ` · ${item.submitted_by}` : ''}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-accent">
                      {t('verifyAdminReview') || 'Analisar'}<ChevronRight size={14} aria-hidden="true" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {section === 'decided' && (
        <div className={card}>
          {data.decided.length === 0 ? (
            <p className="p-8 text-center text-xs text-muted-foreground">{t('verifyAdminDecidedEmpty') || 'Ainda não há decisões.'}</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.decided.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => onOpen(item.id)}
                    className="w-full p-4 sm:p-6 flex items-center gap-4 text-left hover:bg-white/[0.02] transition-colors">
                    <Avatar src={item.logo_url} alt="" className="w-10 h-10 rounded-sm border border-border shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        <span className="truncate">{item.business_name || '—'}</span>
                        {item.status === 'APPROVED' && <VerifiedBadge size={14} />}
                      </span>
                      <span className="block text-xs text-muted-foreground truncate mt-0.5">
                        {t(REQUEST_STATUS_KEYS[item.status])} · {countryName(locale, item.country_code)} · {dateTime(item.decided_at)}
                      </span>
                    </span>
                    <ChevronRight size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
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
    <div className={card}>
      <div className={cardHead}>
        <h3 className="text-sm font-semibold text-foreground">{t('verifyAdminPolicies') || 'Políticas'}</h3>
        <p className="text-xs text-muted-foreground mt-1">{t('verifyAdminPoliciesDesc') || 'O que um especialista tem de enviar para pedir a verificação.'}</p>
      </div>
      <ul className="divide-y divide-border">
        {(Object.keys(POLICY_LABEL_KEYS) as Array<keyof VerificationPolicies>).map((key) => (
          <li key={key} className="p-4 sm:p-6 flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-foreground">{t(POLICY_LABEL_KEYS[key])}</span>
            <div className="flex items-center gap-3">
              {busy === key && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              <span className="text-xs font-semibold text-muted-foreground">
                {policies[key] ? t('verifyAdminOn') : t('verifyAdminOff')}
              </span>
              <Switch
                checked={policies[key]}
                label={t(POLICY_LABEL_KEYS[key])}
                disabled={!canChange || busy !== null}
                onChange={() => void toggle(key)}
              />
            </div>
          </li>
        ))}
      </ul>
      {(error || !canChange) && (
        <div className="p-4 sm:p-6 border-t border-border">
          {error
            ? <p role="alert" className="text-xs font-semibold text-error">{error}</p>
            : <p className="text-xs text-muted-foreground">{t('verifyAdminPoliciesAdminOnly') || 'Só administradores alteram as políticas.'}</p>}
        </div>
      )}
    </div>
  );
}

function Row({ name, children, mono = false }: { name: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="px-6 py-3">
      <p className={fieldLabel}>{name}</p>
      <div className={cn(fieldValue, mono && 'font-mono')}>{children || '—'}</div>
    </div>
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
    <button type="button" onClick={onBack}
      className="flex items-center gap-3 text-xs font-semibold text-muted-foreground hover:text-accent transition-colors">
      <span className="p-2 bg-surface border border-border rounded-sm"><ArrowLeft size={16} /></span>
      {t('tabVerifications') || 'Verificações'}
    </button>
  );

  if (detail.isLoading) {
    return (
      <div className="space-y-8" aria-hidden="true">
        {back}
        <div className="h-28 bg-background border border-border rounded-sm animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="h-72 bg-background border border-border rounded-sm animate-pulse" />
          <div className="h-72 bg-background border border-border rounded-sm animate-pulse" />
        </div>
      </div>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <div className="space-y-8">
        {back}
        <div role="alert" className={cn(card, 'p-6 flex flex-wrap items-center gap-3')}>
          <CircleAlert size={16} className="text-error shrink-0" aria-hidden="true" />
          <p className="text-sm font-semibold text-error flex-1">{t(verificationErrorKey(detail.error))}</p>
          <button type="button" onClick={() => void detail.refetch()} className="ui-pill">{t('retry') || 'Tentar novamente'}</button>
        </div>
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
    <div className="space-y-8">
      {back}

      <div className={cn(card, 'p-6 flex flex-wrap items-center gap-4')}>
        <Avatar src={page.logo_url} alt="" className="w-16 h-16 rounded-sm border border-border shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <span className="truncate">{page.name || '—'}</span>
            {page.is_verified && <VerifiedBadge size={16} label={t('verified') || 'Verificado'} />}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {ver.legal_name} · {countryName(locale, ver.country_code)} · {t(PAGE_STATUS_KEYS[page.verification_status])}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className={card}>
          <div className={cardHead}><h3 className="text-sm font-semibold text-foreground">{t('verifyAdminSectionRequest') || 'Pedido de verificação'}</h3></div>
          <div className="divide-y divide-border/40">
            <Row name={t('verifyAdminRequestStatus') || 'Estado do pedido'}>{t(REQUEST_STATUS_KEYS[ver.status])}</Row>
            <Row name={t('verifyLegalName') || 'Nome legal'}>{ver.legal_name}</Row>
            <Row name={t('verifyCountry') || 'País do NIF'}>{countryName(locale, ver.country_code)}</Row>
            <Row name={t('verifyTaxId') || 'NIF'} mono>{ver.tax_id}</Row>
            <Row name={t('verifyRegistration') || 'Registo profissional'}>{ver.registration_number}</Row>
            {/* Shown as text, never as a link. */}
            <Row name={t('verifyWebsite') || 'Site'}>{ver.website_url}</Row>
            <Row name={t('verifyAdminSubmitted') || 'Enviado'}>{dateTime(ver.created_at)}{ver.submitted_by?.full_name ? ` · ${ver.submitted_by.full_name}` : ''}</Row>
            {ver.reviewed_at && <Row name={t('verifyAdminReviewedAt') || 'Analisado'}>{dateTime(ver.reviewed_at)}{ver.reviewed_by ? ` · ${ver.reviewed_by}` : ''}</Row>}
            {ver.review_note && <Row name={t('verifyAdminNote') || 'Nota para o especialista'}><span className="whitespace-pre-line">{ver.review_note}</span></Row>}
            {ver.revoked_at && <Row name={t('verifyAdminRevokedAt') || 'Retirada'}>{dateTime(ver.revoked_at)}{ver.revoked_by ? ` · ${ver.revoked_by}` : ''}{ver.revoke_reason ? ` — ${ver.revoke_reason}` : ''}</Row>}
          </div>
        </div>

        <div className={card}>
          <div className={cardHead}><h3 className="text-sm font-semibold text-foreground">{t('verifyAdminSectionPage') || 'Página do especialista'}</h3></div>
          <div className="divide-y divide-border/40">
            <Row name={t('category') || 'Categoria'}>{page.categories.map((c) => t(c) || c).join(', ')}</Row>
            <Row name={t('address') || 'Morada'}>{page.address}</Row>
            <Row name={t('email') || 'E-mail'}>{page.email}</Row>
            <Row name={t('phone') || 'Telefone'}>{page.phone}</Row>
            <Row name={t('status') || 'Estado'}>{t(page.status) || page.status}</Row>
            <Row name={t('memberSince') || 'Criada em'}>{date(page.created_at)}</Row>
            <Row name={t('publicIdLabel') || 'ID público'} mono>{page.public_id}</Row>
          </div>
          {page.bio && <p className="px-6 py-4 border-t border-border text-xs text-foreground leading-relaxed whitespace-pre-line">{page.bio}</p>}
        </div>

        <div className={card}>
          <div className={cardHead}><h3 className="text-sm font-semibold text-foreground">{t('verifyAdminSectionOwner') || 'Conta do dono'}</h3></div>
          {!owner ? <p className="p-6 text-xs text-muted-foreground">—</p> : (
            <>
              <div className="px-6 py-4 flex items-center gap-3 border-b border-border">
                <Avatar src={owner.avatar_url} alt="" className="w-12 h-12 rounded-sm border border-border shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground truncate">{owner.full_name || '—'}</p>
                  {owner.username && <p className="text-xs text-muted-foreground truncate">@{owner.username}</p>}
                  {owner.blocked && <p role="alert" className="text-xs font-semibold text-error">{t('verifyAdminAccountBlocked') || 'Esta conta está bloqueada no HIMMIH.'}</p>}
                </div>
              </div>
              <div className="divide-y divide-border/40">
                <Row name={t('email') || 'E-mail'}>{owner.email}</Row>
                <Row name={t('verifyAdminAccountSince') || 'Conta HIMMIH desde'}>{date(owner.account_created_at)}</Row>
                <Row name={t('verifyAdminAccountPlace') || 'Local no perfil'}>{[owner.city, owner.country].filter(Boolean).join(', ')}</Row>
                <Row name={t('verifyAdminPagesCreated') || 'Páginas criadas'}>{String(owner.pages_created)}</Row>
              </div>
              <div className="px-6 py-4 border-t border-border">
                <a href={safeExternalHref(publicSiteUrl(`/profile/${owner.id}`))} target="_blank" rel="noopener noreferrer" className="ui-pill">
                  {t('verifyAdminViewProfile') || 'Perfil HIMMIH'}<ExternalLink size={14} aria-hidden="true" />
                </a>
              </div>
            </>
          )}
        </div>

        <div className={card}>
          <div className={cardHead}><h3 className="text-sm font-semibold text-foreground">{t('verifyAdminSectionLocation') || 'Onde foi feito o pedido'}</h3></div>
          {!location ? (
            <p className="p-6 text-xs text-muted-foreground">{t('verifyAdminNoLocation') || 'Sem localização: o pedido foi enviado sem ela, com a política desligada.'}</p>
          ) : (
            <>
              <div className="divide-y divide-border/40">
                <Row name={t('verifyAdminCoordinates') || 'Coordenadas GPS'} mono>{coord(location.latitude)}, {coord(location.longitude)}</Row>
                <Row name={t('verifyAdminAccuracy') || 'Precisão'}>
                  {location.accuracy_m != null ? (t('verifyAdminAccuracyValue') || 'cerca de {meters} m').replace('{meters}', String(Math.max(1, Math.round(location.accuracy_m)))) : '—'}
                </Row>
                <Row name={t('verifyAdminLocatedAt') || 'Obtida em'}>{dateTime(location.located_at)}</Row>
              </div>
              <div className="px-6 py-4 border-t border-border space-y-3">
                {mapHref && (
                  <a href={safeExternalHref(mapHref)} target="_blank" rel="noopener noreferrer" className="ui-pill">
                    <MapPin size={14} aria-hidden="true" />{t('verifyAdminOpenMap') || 'Abrir no mapa'}<ExternalLink size={14} aria-hidden="true" />
                  </a>
                )}
                <p className="text-xs text-muted-foreground">{t('verifyAdminLocationPrivacy') || 'Visto apenas pela equipa HIMMIH. Use-o para confirmar o especialista e nunca o partilhe.'}</p>
              </div>
            </>
          )}
        </div>
      </div>

      <div className={card}>
        <div className={cardHead}><h3 className="text-sm font-semibold text-foreground">{t('verifyAdminSectionHistory') || 'Pedidos anteriores'}</h3></div>
        {history.length === 0 ? (
          <p className="p-6 text-xs text-muted-foreground">{t('verifyAdminFirstRequest') || 'É o primeiro pedido desta página.'}</p>
        ) : (
          <ul className="divide-y divide-border/40">
            {history.map((item) => (
              <li key={item.id} className="px-6 py-3 text-xs">
                <span className="font-semibold text-foreground">{t(REQUEST_STATUS_KEYS[item.status])}</span>
                <span className="text-muted-foreground"> · {date(item.created_at)}</span>
                {item.review_note && <p className="mt-1 whitespace-pre-line text-muted-foreground">{item.review_note}</p>}
                {item.revoke_reason && <p className="mt-1 whitespace-pre-line text-muted-foreground">{item.revoke_reason}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {ver.status === 'PENDING' && (
        <div className={card}>
          <div className={cardHead}><h3 className="text-sm font-semibold text-foreground">{t('verifyAdminDecision') || 'Decisão'}</h3></div>
          <div className="p-6 space-y-3">
            <label htmlFor="verification-note" className={fieldLabel}>{t('verifyAdminNote') || 'Nota para o especialista'}</label>
            <textarea id="verification-note" className="ui-input w-full" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t('verifyAdminNoteHint') || 'Mostrada ao especialista. Obrigatória para não aprovar.'}</p>
            {error && <p role="alert" className="text-xs font-semibold text-error">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="ui-pill" disabled={busy} onClick={() => decide(false)}>{t('verifyAdminReject') || 'Não aprovar'}</button>
              <button type="button" className="ui-pill ui-pill--primary" disabled={busy} onClick={() => decide(true)}>
                {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{t('verifyAdminApprove') || 'Aprovar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {ver.status === 'APPROVED' && page.is_verified && (
        <div className={card}>
          <div className={cardHead}>
            <h3 className="text-sm font-semibold text-foreground">{t('verifyAdminRevokeTitle') || 'Retirar a verificação'}</h3>
            <p className="text-xs text-muted-foreground mt-1">{t('verifyAdminRevokeDesc') || 'Por exemplo, uma cédula caducada ou uma página que mudou de dono. O selo desaparece e o especialista é avisado com o motivo.'}</p>
          </div>
          <div className="p-6 space-y-3">
            <label htmlFor="verification-revoke" className={fieldLabel}>{t('verifyAdminRevokeReason') || 'Motivo'}</label>
            <textarea id="verification-revoke" className="ui-input w-full" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            {error && <p role="alert" className="text-xs font-semibold text-error">{error}</p>}
            <div className="flex justify-end">
              <button type="button" className="ui-pill" disabled={busy} onClick={revoke}>
                {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{t('verifyAdminRevokeAction') || 'Retirar verificação'}
              </button>
            </div>
          </div>
        </div>
      )}

      {ver.status !== 'PENDING' && !(ver.status === 'APPROVED' && page.is_verified) && (
        <p className="text-xs text-muted-foreground">
          {(t('verifyAdminAlreadyDecided') || 'Este pedido já foi decidido. A página está agora: {status}.').replace('{status}', t(PAGE_STATUS_KEYS[page.verification_status]))}
        </p>
      )}
    </div>
  );
}

export default AdminSpecialistVerifications;
