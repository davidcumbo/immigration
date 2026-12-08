import React, { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck, Building2, CheckCircle2, Flag, Handshake, Landmark, Loader2, Megaphone, ShieldCheck, Wallet, XCircle,
} from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useToast } from '../../lib/ToastContext';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { fillCopy } from '../../lib/bookingTime';
import { listProductTransfers, type ProductTransfers } from '../../lib/transferEvidenceClient';
import {
  HB_REFUSAL_KEYS, centsToInput, confirmAdsDeposit, fetchAdsReviews, fetchBusinessReviews, fetchVerificationDetail,
  formatAmount, newIdempotencyKey, parseAmountToCents, readRefusal, resolveAdsReport, reviewAdsCampaign,
  reviewAdsVerification, reviewOffer, reviewOrganizationVerification, reviewPartner,
  type AdsCampaignCase, type AdsReport, type AdsVerification, type BizOffer, type BizPartner, type BizVerification,
  type HbRefusal, type HbResult,
} from '../../lib/adminBusinessRequests';
import { DashCard, DashTabs } from '../../dashboard/DashKit';
import { AdminAdsRevenuePanel } from '../AdminAdsRevenuePanel';
import { AdminProductTransfers } from '../AdminProductTransfers';
import { AdminTransferEvidenceLegend, AdminTransferEvidenceRow, useAdminTransferEvidence } from '../TransferEvidence';

/**
 * The staff console's "HIMMIH Business" section (the owner, 2026-11-07: "todos pedidos de negócio (HIMMIH BUSINESS e
 * HIMMIH ads) passam dentro da secção"). Every request of the two products waits here, one sub-section at a time with
 * what waits counted on its pill:
 *   Pagamentos             the bank-transfer queue (AdminProductTransfers, as built for Financeiro, moved here unchanged)
 *   Confirmar depósitos    an Ads deposit is confirmed for the amount that ARRIVED, as Ads Manager asks it
 *   Finanças               prepaid ads delivery revenue (same Worker figures as Financeiro overview)
 *   Organizações, Parceiros e ofertas, Campanhas, Anunciantes, Denúncias de anúncios
 * The administrator and workers holding 'himmih_business' open it. The database decides every read and decision
 * (20261107210000_console_business_requests.sql): a campaign that needs a senior reviewer and an ENTERPRISE verification
 * stay with an Ads administrator, and nobody decides on an organization or ad account they belong to. A refusal is said
 * in words, in red, beside the request — never swallowed. Text an organization or advertiser wrote is shown as text, and
 * its links are never live: a reviewer opens them deliberately, by copying them.
 */

type Sub = 'transfers' | 'deposits' | 'finance' | 'organizations' | 'partners' | 'campaigns' | 'advertisers' | 'reports';

function useDates() {
  const { language } = useLanguage();
  const locale = language === 'pt' ? 'pt-PT' : language;
  return {
    locale,
    day: (iso: string | null | undefined) => {
      if (!iso) return '—';
      const date = new Date(iso);
      return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
    },
  };
}

/** Red words for a refusal (an error is always red: AGENTS.md), announced to screen readers. */
function Refusal({ refusal }: { refusal: HbRefusal | null }) {
  const { t } = useLanguage();
  if (!refusal) return null;
  return <p className="text-error text-xs font-semibold" role="alert">{t(HB_REFUSAL_KEYS[refusal])}</p>;
}

/** One decision at a time per request: busy while it runs, its refusal kept beside it, the section reloaded after it. */
function useDecision() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<HbRefusal | null>(null);
  const run = async (action: () => Promise<HbResult>, doneKey: string) => {
    setBusy(true);
    setRefusal(null);
    try {
      const result = await action();
      if ('refusal' in result) {
        setRefusal(result.refusal);
        if (result.refusal === 'already_decided' || result.refusal === 'not_found') {
          void queryClient.invalidateQueries({ queryKey: queryKeys.admin.himmihBusiness(session?.user.id) });
        }
      } else {
        addToast(t(doneKey), 'success');
        await queryClient.invalidateQueries({ queryKey: queryKeys.admin.himmihBusiness(session?.user.id) });
      }
    } catch {
      setRefusal('failed');
    } finally {
      setBusy(false);
    }
  };
  return { busy, refusal, run };
}

/** The reason field every refusal needs (the requester reads it). */
function ReasonField({ id, value, onChange, hint }: { id: string; value: string; onChange(value: string): void; hint?: string }) {
  const { t } = useLanguage();
  return (
    <label className="dash-field" htmlFor={id}>
      <span className="dash-field-label">{t('hbReasonLabel')}</span>
      <textarea id={id} className="dash-textarea" rows={2} maxLength={500} value={value} onChange={(event) => onChange(event.target.value)} />
      <span className="dash-card-desc">{hint ?? t('hbReasonHint')}</span>
    </label>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="dash-row-desc">
      <span className="dash-strong">{label}:</span> <span className="break-words">{children}</span>
    </span>
  );
}

function Loading() {
  return <p className="dash-empty"><Loader2 size={16} className="mr-2 inline animate-spin" aria-hidden="true" /></p>;
}

function ReadFailed({ error }: { error: unknown }) {
  const { t } = useLanguage();
  const refusal = readRefusal(error);
  return <p className="text-error text-xs font-semibold" role="alert">{t('hbLoadFailed')} {t(HB_REFUSAL_KEYS[refusal])}</p>;
}

// ── Business ─────────────────────────────────────────────────────────────────────────────────────────────────────────

function VerificationDetail({ id }: { id: string }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const { day } = useDates();
  const detail = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.admin.himmihVerificationDetail(session?.user.id, id),
    queryFn: () => fetchVerificationDetail(id),
    enabled: Boolean(session),
  });
  if (detail.isPending) return <Loading />;
  if (detail.isError) return <ReadFailed error={detail.error} />;
  const { creator, location, organization, history } = detail.data;
  return (
    <span className="dash-row-main">
      {creator && <Fact label={t('hbCreator')}>{[creator.full_name, creator.email].filter(Boolean).join(' · ') || '—'}</Fact>}
      {creator && <Fact label={t('hbAccountSince')}>{day(creator.account_created_at)} · {fillCopy(t('hbOrganizationsCreated'), { count: String(creator.organizations_created) })}</Fact>}
      {creator?.blocked && <span className="dash-chip dash-chip--bad">{t('hbCreatorBlocked')}</span>}
      <Fact label={t('hbCreatedFrom')}>{location ? [location.network_city, location.network_country].filter(Boolean).join(', ') || '—' : '—'}</Fact>
      <Fact label={t('hbMembers')}>{organization.members_count}</Fact>
      {organization.description && <Fact label={t('hbDescription')}><span className="whitespace-pre-wrap">{organization.description}</span></Fact>}
      <Fact label={t('hbHistory')}>{history.length ? history.map((h) => `${h.status} · ${day(h.created_at)}`).join(' — ') : t('hbNoHistory')}</Fact>
    </span>
  );
}

function OrganizationVerificationItem({ item }: { item: BizVerification }) {
  const { t } = useLanguage();
  const { day } = useDates();
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState(false);
  const decision = useDecision();
  return (
    <li className="dash-row dash-row--wrap">
      <span className="dash-row-main">
        <span className="dash-row-title">{item.organization_name}</span>
        <Fact label={t('hbLegalName')}>{item.legal_name}</Fact>
        <Fact label={t('hbRegistration')}>{[item.country_code, item.registration_number, item.tax_id].filter(Boolean).join(' · ') || '—'}</Fact>
        {item.website_url && <Fact label={t('hbWebsite')}><span className="select-all">{item.website_url}</span></Fact>}
        <Fact label={t('hbSubmitted')}>{[item.submitted_by, day(item.created_at)].filter(Boolean).join(' · ')}</Fact>
        <button type="button" className="dash-btn self-start" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? t('hbHideDetail') : t('hbShowDetail')}
        </button>
        {open && <VerificationDetail id={item.id} />}
        <ReasonField id={`hb-ov-${item.id}`} value={reason} onChange={setReason} />
        <Refusal refusal={decision.refusal} />
      </span>
      <span className="dash-row-actions">
        <button type="button" className="dash-btn" disabled={decision.busy || !reason.trim()}
          onClick={() => void decision.run(() => reviewOrganizationVerification(item.id, false, reason), 'hbDoneRejected')}>
          <XCircle size={14} aria-hidden="true" /> {t('hbReject')}
        </button>
        <button type="button" className="dash-btn dash-btn--ink" disabled={decision.busy}
          onClick={() => void decision.run(() => reviewOrganizationVerification(item.id, true, reason), 'hbDoneApproved')}>
          {decision.busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />} {t('hbApprove')}
        </button>
      </span>
    </li>
  );
}

function PartnerItem({ item }: { item: BizPartner }) {
  const { t } = useLanguage();
  const { day } = useDates();
  const [reason, setReason] = useState('');
  const decision = useDecision();
  return (
    <li className="dash-row dash-row--wrap">
      <span className="dash-row-main">
        <span className="dash-row-title">{item.organization}</span>
        <Fact label={t('hbOffering')}>{[item.offering_name, item.category, item.partner_type, item.commercial_model].filter(Boolean).join(' · ')}</Fact>
        <Fact label={t('hbCountries')}>{(item.country_codes ?? []).join(', ') || '—'}</Fact>
        {item.website_url && <Fact label={t('hbWebsite')}><span className="select-all">{item.website_url}</span></Fact>}
        <Fact label={t('hbSubmitted')}>{item.verification_status} · {day(item.submitted_at)}</Fact>
        <ReasonField id={`hb-pp-${item.organization_id}`} value={reason} onChange={setReason} />
        <Refusal refusal={decision.refusal} />
      </span>
      <span className="dash-row-actions">
        <button type="button" className="dash-btn" disabled={decision.busy || reason.trim().length < 3}
          onClick={() => void decision.run(() => reviewPartner(item.organization_id, 'REJECTED', reason), 'hbDoneRejected')}>
          <XCircle size={14} aria-hidden="true" /> {t('hbReject')}
        </button>
        <button type="button" className="dash-btn dash-btn--ink" disabled={decision.busy}
          onClick={() => void decision.run(() => reviewPartner(item.organization_id, 'APPROVED', reason), 'hbDoneApproved')}>
          <CheckCircle2 size={14} aria-hidden="true" /> {t('hbApprove')}
        </button>
      </span>
    </li>
  );
}

function OfferItem({ item }: { item: BizOffer }) {
  const { t } = useLanguage();
  const { day, locale } = useDates();
  const [reason, setReason] = useState('');
  const decision = useDecision();
  return (
    <li className="dash-row dash-row--wrap">
      <span className="dash-row-main">
        <span className="dash-row-title">{item.name}</span>
        <Fact label={t('hbOrganization')}>{item.organization}</Fact>
        {item.description && <Fact label={t('hbDescription')}><span className="whitespace-pre-wrap">{item.description}</span></Fact>}
        <Fact label={t('hbPrice')}>
          {[item.price_cents != null && item.currency ? formatAmount(item.price_cents, item.currency, locale) : null, item.discount_text].filter(Boolean).join(' · ') || '—'}
        </Fact>
        {item.destination_url && <Fact label={t('hbDestination')}><span className="select-all">{item.destination_url}</span></Fact>}
        <Fact label={t('hbSubmitted')}>{day(item.submitted_at)}{item.expires_at ? ` · ${t('hbExpires')} ${day(item.expires_at)}` : ''}</Fact>
        <ReasonField id={`hb-of-${item.id}`} value={reason} onChange={setReason} />
        <Refusal refusal={decision.refusal} />
      </span>
      <span className="dash-row-actions">
        <button type="button" className="dash-btn" disabled={decision.busy || reason.trim().length < 3}
          onClick={() => void decision.run(() => reviewOffer(item.id, 'REJECTED', reason), 'hbDoneRejected')}>
          <XCircle size={14} aria-hidden="true" /> {t('hbReject')}
        </button>
        <button type="button" className="dash-btn dash-btn--ink" disabled={decision.busy}
          onClick={() => void decision.run(() => reviewOffer(item.id, 'APPROVED', reason), 'hbDoneApproved')}>
          <CheckCircle2 size={14} aria-hidden="true" /> {t('hbApprove')}
        </button>
      </span>
    </li>
  );
}

// ── Ads ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The two Ads decisions an Ads administrator keeps: said before the reviewer tries. */
function SeniorNotice({ show, isAdministrator, text }: { show: boolean; isAdministrator: boolean; text: string }) {
  if (!show) return null;
  return <span className={isAdministrator ? 'dash-chip dash-chip--accent' : 'dash-chip'}>{text}</span>;
}

function CampaignItem({ item, isAdministrator }: { item: AdsCampaignCase; isAdministrator: boolean }) {
  const { t } = useLanguage();
  const { day, locale } = useDates();
  const [reason, setReason] = useState('');
  const decision = useDecision();
  const seniorOnly = item.requires_senior && !isAdministrator;
  const budget = item.campaign.budget_cents != null ? formatAmount(item.campaign.budget_cents, 'USD', locale) : '—';
  return (
    <li className="dash-row dash-row--wrap">
      <span className="dash-row-main">
        <span className="dash-row-title">{item.campaign.name}</span>
        <Fact label={t('hbAdvertiser')}>{item.account.name} · {item.account.verification_level}{item.account.high_risk ? ` · ${t('hbHighRisk')}` : ''}</Fact>
        <Fact label={t('hbCampaign')}>{[item.campaign.objective, item.campaign.budget_type, budget].filter(Boolean).join(' · ')} · {day(item.campaign.start_at)} – {day(item.campaign.end_at)}</Fact>
        {item.creatives.map((creative) => (
          <Fact key={creative.id} label={t('hbCreative')}>
            {[creative.headline, creative.primary_text].filter(Boolean).join(' — ')}
            {creative.destination_url && <> · <span className="select-all">{creative.destination_url}</span></>}
          </Fact>
        ))}
        <SeniorNotice show={item.requires_senior} isAdministrator={isAdministrator} text={t('hbSeniorCampaign')} />
        <ReasonField id={`hb-kc-${item.case_id}`} value={reason} onChange={setReason} hint={t('hbReasonHintAds')} />
        <Refusal refusal={decision.refusal} />
      </span>
      <span className="dash-row-actions">
        <button type="button" className="dash-btn" disabled={decision.busy || reason.trim().length < 5}
          onClick={() => void decision.run(() => reviewAdsCampaign(item.campaign.id, 'REJECTED', reason), 'hbDoneRejected')}>
          <XCircle size={14} aria-hidden="true" /> {t('hbReject')}
        </button>
        <button type="button" className="dash-btn" disabled={decision.busy || seniorOnly}
          onClick={() => void decision.run(() => reviewAdsCampaign(item.campaign.id, 'LIMITED', reason), 'hbDoneApproved')}>
          {t('hbApproveLimited')}
        </button>
        <button type="button" className="dash-btn dash-btn--ink" disabled={decision.busy || seniorOnly}
          onClick={() => void decision.run(() => reviewAdsCampaign(item.campaign.id, 'APPROVED', reason), 'hbDoneApproved')}>
          <CheckCircle2 size={14} aria-hidden="true" /> {t('hbApprove')}
        </button>
      </span>
    </li>
  );
}

function AdvertiserItem({ item, isAdministrator }: { item: AdsVerification; isAdministrator: boolean }) {
  const { t } = useLanguage();
  const { day } = useDates();
  const [reason, setReason] = useState('');
  const decision = useDecision();
  const enterprise = item.requested_level === 'ENTERPRISE_VERIFIED';
  return (
    <li className="dash-row dash-row--wrap">
      <span className="dash-row-main">
        <span className="dash-row-title">{item.account.name}</span>
        <Fact label={t('hbRequestedLevel')}>{item.requested_level} ({t('hbCurrentLevel')}: {item.account.verification_level})</Fact>
        <Fact label={t('hbLegalName')}>{item.legal_name ?? '—'}</Fact>
        <Fact label={t('hbRegistration')}>{[item.country_code, item.registration_number].filter(Boolean).join(' · ') || '—'}</Fact>
        {item.website_url && <Fact label={t('hbWebsite')}><span className="select-all">{item.website_url}</span></Fact>}
        <Fact label={t('hbSubmitted')}>{day(item.created_at)}</Fact>
        <SeniorNotice show={enterprise} isAdministrator={isAdministrator} text={t('hbEnterpriseVerification')} />
        <ReasonField id={`hb-av-${item.id}`} value={reason} onChange={setReason} hint={t('hbReasonHintAds')} />
        <Refusal refusal={decision.refusal} />
      </span>
      <span className="dash-row-actions">
        <button type="button" className="dash-btn" disabled={decision.busy || reason.trim().length < 5}
          onClick={() => void decision.run(() => reviewAdsVerification(item.id, false, reason), 'hbDoneRejected')}>
          <XCircle size={14} aria-hidden="true" /> {t('hbReject')}
        </button>
        <button type="button" className="dash-btn dash-btn--ink" disabled={decision.busy || (enterprise && !isAdministrator)}
          onClick={() => void decision.run(() => reviewAdsVerification(item.id, true, reason), 'hbDoneApproved')}>
          <CheckCircle2 size={14} aria-hidden="true" /> {t('hbApprove')}
        </button>
      </span>
    </li>
  );
}

function ReportItem({ item }: { item: AdsReport }) {
  const { t } = useLanguage();
  const { day } = useDates();
  const [reason, setReason] = useState('');
  const decision = useDecision();
  const remove = () => {
    if (!window.confirm(t('hbRemoveAdConfirm'))) return;
    void decision.run(() => resolveAdsReport(item.unit_id, 'REMOVE_AD', reason), 'hbDoneRemoved');
  };
  return (
    <li className="dash-row dash-row--wrap">
      <span className="dash-row-main">
        <span className="dash-row-title">{item.creative.headline ?? item.campaign.name}</span>
        <Fact label={t('hbReports')}>{fillCopy(t('hbReportCount'), { count: String(item.reports) })} · {(item.reasons ?? []).join(', ') || '—'} · {day(item.first_at)}</Fact>
        <Fact label={t('hbAdvertiser')}>{item.account.name} · {item.account.verification_level}</Fact>
        <Fact label={t('hbCampaign')}>{item.campaign.name} · {item.campaign.status}</Fact>
        {item.creative.primary_text && <Fact label={t('hbCreative')}>{item.creative.primary_text}</Fact>}
        {item.creative.destination_url && <Fact label={t('hbDestination')}><span className="select-all">{item.creative.destination_url}</span></Fact>}
        {(item.details ?? []).map((detail, index) => (
          // What reporters wrote: shown as text, never as markup.
          <Fact key={index} label={t('hbReporterWrote')}><span className="whitespace-pre-wrap">{detail}</span></Fact>
        ))}
        <span className="dash-card-desc">{t('hbReportPrivacy')}</span>
        <ReasonField id={`hb-rp-${item.unit_id}`} value={reason} onChange={setReason} hint={t('hbReasonHintAds')} />
        <Refusal refusal={decision.refusal} />
      </span>
      <span className="dash-row-actions">
        <button type="button" className="dash-btn" disabled={decision.busy}
          onClick={() => void decision.run(() => resolveAdsReport(item.unit_id, 'DISMISS', reason), 'hbDoneDismissed')}>
          {t('hbDismiss')}
        </button>
        <button type="button" className="dash-btn dash-btn--ink" disabled={decision.busy || reason.trim().length < 5} onClick={remove}>
          <XCircle size={14} aria-hidden="true" /> {t('hbRemoveAd')}
        </button>
      </span>
    </li>
  );
}

type Deposit = ProductTransfers['ads_deposits'][number];

/**
 * One Ads deposit confirmed for what ARRIVED at the bank: the amount received (at most what was asked), its currency, who
 * paid and, above the amount the database sets, the verified bank claim. "Add funds" posts a ledger entry; the database
 * refuses what does not match. One idempotency key per request, so a retry never adds the funds twice.
 */
function DepositConfirmItem({ item, evidence }: { item: Deposit; evidence: ReturnType<typeof useAdminTransferEvidence> }) {
  const { t } = useLanguage();
  const { day, locale } = useDates();
  const [received, setReceived] = useState(centsToInput(item.amount_cents));
  const [currency, setCurrency] = useState(item.currency);
  const [payer, setPayer] = useState('');
  const [claim, setClaim] = useState('');
  const [comment, setComment] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);
  const decision = useDecision();
  const confirm = () => {
    const cents = parseAmountToCents(received);
    const valid = cents !== null && cents <= item.amount_cents && /^[A-Za-z]{3}$/.test(currency.trim()) && payer.trim().length > 0
      && (!claim.trim() || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(claim.trim()));
    setInvalid(!valid);
    if (!valid || cents === null) return;
    if (!window.confirm(fillCopy(t('hbConfirmDepositAsk'), { amount: formatAmount(cents, currency, locale), name: item.account_name }))) return;
    void decision.run(() => confirmAdsDeposit({
      depositId: item.id, idempotencyKey, receivedCents: cents, receivedCurrency: currency, payerReference: payer,
      paymentClaimId: claim, note: comment,
    }), 'hbDoneConfirmed');
  };
  const id = (name: string) => `hb-dp-${name}-${item.id}`;
  return (
    <AdminTransferEvidenceRow
      reference={item.reference} state={evidence.stateOf(item.reference)} onChanged={evidence.reload}
      head={<>
        <span className="dash-row-title">{item.account_name}</span>
        {item.requester_name && <span className="dash-row-desc">{item.requester_name}</span>}
        <span className="dash-row-value">{formatAmount(item.amount_cents, item.currency, locale)}</span>
        <span className="dash-row-desc">{day(item.created_at)}</span>
      </>}
    >
      <div className="dash-form">
        <label className="dash-field" htmlFor={id('received')}>
          <span className="dash-field-label">{t('hbReceivedAmount')}</span>
          <input id={id('received')} className="dash-input" inputMode="decimal" value={received} onChange={(event) => setReceived(event.target.value)} />
        </label>
        <label className="dash-field" htmlFor={id('currency')}>
          <span className="dash-field-label">{t('hbReceivedCurrency')}</span>
          <input id={id('currency')} className="dash-input uppercase" maxLength={3} value={currency} onChange={(event) => setCurrency(event.target.value)} />
        </label>
        <label className="dash-field" htmlFor={id('payer')}>
          <span className="dash-field-label">{t('hbPayer')}</span>
          <input id={id('payer')} className="dash-input" maxLength={200} value={payer} onChange={(event) => setPayer(event.target.value)} />
        </label>
        <label className="dash-field" htmlFor={id('claim')}>
          <span className="dash-field-label">{t('hbClaim')}</span>
          <input id={id('claim')} className="dash-input font-mono" maxLength={36} value={claim} onChange={(event) => setClaim(event.target.value)} />
          <span className="dash-card-desc">{t('hbClaimHint')}</span>
        </label>
        <label className="dash-field dash-field--wide" htmlFor={id('note')}>
          <span className="dash-field-label">{t('hbNote')}</span>
          <input id={id('note')} className="dash-input" maxLength={500} value={comment} onChange={(event) => setComment(event.target.value)} />
        </label>
        <div className="dash-field--wide flex flex-wrap items-center gap-2">
          <button type="button" className="dash-btn dash-btn--ink" disabled={decision.busy} onClick={confirm}>
            {decision.busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Wallet size={14} aria-hidden="true" />} {t('hbAddFunds')}
          </button>
          <span className="dash-card-desc">{t('hbAddFundsHint')}</span>
        </div>
        {invalid && <p className="text-error text-xs font-semibold dash-field--wide" role="alert">{t('hbDepositInvalid')}</p>}
        <div className="dash-field--wide"><Refusal refusal={decision.refusal} /></div>
      </div>
    </AdminTransferEvidenceRow>
  );
}

function DepositsSub({ deposits }: { deposits: Deposit[] }) {
  const { t } = useLanguage();
  const evidence = useAdminTransferEvidence(deposits.map((item) => item.reference));
  return (
    <DashCard span={12} title={t('hbSubDeposits')} description={t('hbDepositsHint')}>
      {deposits.length === 0 ? <p className="dash-empty">{t('hbNothingWaiting')}</p> : (
        <>
          <AdminTransferEvidenceLegend />
          <ul className="dash-rows">
            {deposits.map((item) => <DepositConfirmItem key={item.id} item={item} evidence={evidence} />)}
          </ul>
        </>
      )}
    </DashCard>
  );
}

function ListCard({ title, description, empty, children }: { title: string; description?: string; empty: boolean; children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <DashCard span={12} title={title} description={description}>
      {empty ? <p className="dash-empty">{t('hbNothingWaiting')}</p> : <ul className="dash-rows">{children}</ul>}
    </DashCard>
  );
}

// ── The section ──────────────────────────────────────────────────────────────────────────────────────────────────────

export function HimmihBusinessSection({ isAdministrator }: { isAdministrator: boolean }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const viewer = session?.user.id;
  const [sub, setSub] = useState<Sub>('transfers');
  // What waits, for the pills. The transfer queue keeps its own read inside AdminProductTransfers; this one counts it and
  // hands the Ads deposits to "Confirmar depósitos".
  const transfers = useQuery({ ...sensitiveQueryOptions(), queryKey: queryKeys.admin.himmihBusinessTransfers(viewer), queryFn: listProductTransfers });
  const business = useQuery({ ...sensitiveQueryOptions(), queryKey: queryKeys.admin.himmihBusinessReviews(viewer), queryFn: fetchBusinessReviews });
  const ads = useQuery({ ...sensitiveQueryOptions(), queryKey: queryKeys.admin.himmihAdsReviews(viewer), queryFn: fetchAdsReviews });

  const count = {
    transfers: transfers.data ? transfers.data.business_plans.length + transfers.data.business_credits.length + transfers.data.ads_deposits.length : 0,
    deposits: transfers.data?.ads_deposits.length ?? 0,
    finance: 0,
    organizations: business.data?.verifications.length ?? 0,
    partners: business.data ? business.data.partners.length + business.data.offers.length : 0,
    campaigns: ads.data?.campaigns.length ?? 0,
    advertisers: ads.data?.verifications.length ?? 0,
    reports: ads.data?.reports.length ?? 0,
  } satisfies Record<Sub, number>;

  const subs: { id: Sub; label: string; icon: typeof Wallet }[] = [
    { id: 'transfers', label: t('hbSubTransfers'), icon: Landmark },
    { id: 'deposits', label: t('hbSubDeposits'), icon: Wallet },
    { id: 'finance', label: t('hbSubFinance'), icon: Megaphone },
    { id: 'organizations', label: t('hbSubOrganizations'), icon: Building2 },
    { id: 'partners', label: t('hbSubPartners'), icon: Handshake },
    { id: 'campaigns', label: t('hbSubCampaigns'), icon: Megaphone },
    { id: 'advertisers', label: t('hbSubAdvertisers'), icon: BadgeCheck },
    { id: 'reports', label: t('hbSubReports'), icon: Flag },
  ];

  const businessBody = (render: (data: NonNullable<typeof business.data>) => ReactNode) =>
    business.isPending ? <DashCard span={12}><Loading /></DashCard>
      : business.isError ? <DashCard span={12}><ReadFailed error={business.error} /></DashCard>
      : render(business.data);
  const adsBody = (render: (data: NonNullable<typeof ads.data>) => ReactNode) =>
    ads.isPending ? <DashCard span={12}><Loading /></DashCard>
      : ads.isError ? <DashCard span={12}><ReadFailed error={ads.error} /></DashCard>
      : render(ads.data);

  return (
    <div className="dash-grid" data-testid="himmih-business-section">
      <div className="dash-span-12">
        <DashTabs label={t('tabHimmihBusiness')} role="tablist">
          {subs.map((entry) => (
            <button key={entry.id} type="button" role="tab" className="dash-tab" aria-selected={sub === entry.id} onClick={() => setSub(entry.id)}>
              <entry.icon size={14} aria-hidden="true" />
              {entry.label}
              {!!count[entry.id] && <span className="dash-nav-count">{count[entry.id]}</span>}
            </button>
          ))}
        </DashTabs>
      </div>

      {sub === 'transfers' && <AdminProductTransfers />}

      {sub === 'deposits' && (
        transfers.isPending ? <DashCard span={12}><Loading /></DashCard>
          : transfers.isError ? <DashCard span={12}><p className="text-error text-xs font-semibold" role="alert">{t('hbLoadFailed')}</p></DashCard>
          : <DepositsSub deposits={transfers.data.ads_deposits} />
      )}

      {sub === 'finance' && <AdminAdsRevenuePanel />}

      {sub === 'organizations' && businessBody((data) => (
        <ListCard title={t('hbSubOrganizations')} description={t('hbOrganizationsHint')} empty={data.verifications.length === 0}>
          {data.verifications.map((item) => <OrganizationVerificationItem key={item.id} item={item} />)}
        </ListCard>
      ))}

      {sub === 'partners' && businessBody((data) => (
        <>
          <ListCard title={t('hbPartnersTitle')} empty={data.partners.length === 0}>
            {data.partners.map((item) => <PartnerItem key={item.organization_id} item={item} />)}
          </ListCard>
          <ListCard title={t('hbOffersTitle')} empty={data.offers.length === 0}>
            {data.offers.map((item) => <OfferItem key={item.id} item={item} />)}
          </ListCard>
        </>
      ))}

      {sub === 'campaigns' && adsBody((data) => (
        <ListCard title={t('hbSubCampaigns')} description={t('hbCampaignsHint')} empty={data.campaigns.length === 0}>
          {data.campaigns.map((item) => <CampaignItem key={item.case_id} item={item} isAdministrator={isAdministrator} />)}
        </ListCard>
      ))}

      {sub === 'advertisers' && adsBody((data) => (
        <ListCard title={t('hbSubAdvertisers')} description={t('hbAdvertisersHint')} empty={data.verifications.length === 0}>
          {data.verifications.map((item) => <AdvertiserItem key={item.id} item={item} isAdministrator={isAdministrator} />)}
        </ListCard>
      ))}

      {sub === 'reports' && adsBody((data) => (
        <ListCard title={t('hbSubReports')} empty={data.reports.length === 0}>
          {data.reports.map((item) => <ReportItem key={item.unit_id} item={item} />)}
        </ListCard>
      ))}

      <p className="dash-span-12 dash-card-desc">
        <ShieldCheck size={14} className="mr-1 inline" aria-hidden="true" />
        {t('hbSectionRule')}
      </p>
    </div>
  );
}
