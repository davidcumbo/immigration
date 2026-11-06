import { useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity, BadgeCheck, ClipboardCheck, Flag, Landmark, LayoutDashboard, Receipt, ScrollText, SlidersHorizontal, Users, type LucideIcon,
} from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { adminConfirmManualDeposit, adminRejectManualDeposit, rpc, type AdminManualDepositRow, type AdminManualDeposits } from '../api';
import {
  ADVERTISER_TYPES, centsToInput, formatDate, formatMoney, LEDGER_LABELS, OBJECTIVES, parseMoneyToCents, placementLabel, policyFlagLabel, settingDescription,
  VERIFICATION_LABELS,
} from '../format';
import { targetingSentence } from '../targeting';
import { useAdsT } from '../i18n';
import { randomUrlToken } from '../../lib/adsHandoff';
import { isUuid } from '../../lib/isUuid';
import { matchesPaymentSearch } from '../../lib/paymentReferences';
import { AdsTransferEvidence, useAdsTransferEvidence } from '../components/TransferEvidence';
import { AdPreview, Card, EmptyState, ErrorNote, Field, MetricCard, Notice, PageHeader, Spinner } from '../ui';
import type { Targeting } from '../types';

type Section = 'overview' | 'reviews' | 'reports' | 'verification' | 'advertisers' | 'billing' | 'transfers' | 'policy' | 'system' | 'risk';

// Labels are read through t() at render: admin.section.<id>.
const SECTIONS: Array<{ id: Section; icon: LucideIcon; disabled?: boolean }> = [
  { id: 'overview', icon: LayoutDashboard },
  { id: 'reviews', icon: ClipboardCheck },
  { id: 'reports', icon: Flag },
  { id: 'verification', icon: BadgeCheck },
  { id: 'advertisers', icon: Users },
  { id: 'billing', icon: Receipt },
  { id: 'transfers', icon: Landmark },
  { id: 'policy', icon: ScrollText },
  { id: 'system', icon: SlidersHorizontal },
  { id: 'risk', icon: Activity, disabled: true },
];

/** Each placement's delivery switch. */
const DELIVERY_FLAGS = new Set(['ads.feed', 'ads.shorts', 'ads.stories', 'ads.explore', 'ads.search', 'ads.panfilo']);
/**
 * The switches whose placement has shipped in the HIMMIH app (src/lib/ads + its surface). The others
 * stay locked: switching on a placement that cannot draw an ad would book and bill a slot nobody sees.
 * Each one is added here in the release that ships its surface, after it was verified in production.
 */
const SHIPPED_DELIVERY_FLAGS = new Set(['ads.feed', 'ads.stories', 'ads.explore', 'ads.search', 'ads.panfilo', 'ads.shorts']);
const FLAG_PLACEMENT: Record<string, string> = {
  'ads.feed': 'FEED', 'ads.shorts': 'SHORTS', 'ads.stories': 'STORIES', 'ads.explore': 'EXPLORE', 'ads.search': 'SEARCH', 'ads.panfilo': 'PANFILO_SPONSORED',
};
const REPORT_REASONS = ['MISLEADING', 'SCAM', 'INAPPROPRIATE', 'ILLEGAL', 'IRRELEVANT', 'OTHER'] as const;

interface Setting { key: string; value: unknown; description: string | null; updated_at: string }

interface Queue {
  campaigns: Array<{
    case_id: string; requires_senior: boolean; flags: { blocked: string[]; review: string[] }; opened_at: string;
    campaign: { id: string; name: string; objective: string; budget_type: string; budget_cents: number; start_at: string; end_at: string };
    account: { id: string; name: string; advertiser_type: string; verification_level: string; tier: string; high_risk: boolean };
    ad_set: { placements: string[]; placement_mode?: 'AUTO' | 'MANUAL'; targeting: Record<string, string[]>; billing_event: string; bid_cents: number } | null;
    creatives: Array<{
      id: string; headline: string; primary_text: string | null; cta: string; destination_url: string; destination_host: string;
      media_key: string | null; poster_key?: string | null; format?: string; flags: { review: string[] };
    }>;
  }>;
  verifications: Array<{ id: string; requested_level: string; legal_name: string; registration_number: string | null; website_url: string | null; country_code: string; created_at: string;
    account: { id: string; name: string; advertiser_type: string; verification_level: string; tier: string } }>;
  billing_cases: Array<{ id: string; note: string; created_at: string; account: { id: string; name: string } }>;
  /** Open reports from the ad menu, grouped per ad. Reporter identities never leave the database. */
  ad_reports?: Array<{
    unit_id: string; reports: number; reasons: string[] | null; details: string[] | null; first_at: string;
    campaign: { id: string; name: string; status: string };
    account: { id: string; name: string; verification_level: string };
    creative: {
      id: string; headline: string; primary_text: string | null; cta: string; destination_url: string; destination_host: string;
      media_key: string | null; poster_key?: string | null; format: string;
    };
  }>;
}

function useAction(onDone?: () => void) {
  const { t } = useAdsT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await fn();
      setMessage(success);
      onDone?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.actionFailed'));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, message, run };
}

function ReviewItem({ item, isAdmin, onDone }: { item: Queue['campaigns'][number]; isAdmin: boolean; onDone(): void }) {
  const { t } = useAdsT();
  const { bootstrap } = useAds();
  const [note, setNote] = useState('');
  const action = useAction(onDone);
  const decide = (decision: 'APPROVED' | 'LIMITED' | 'REJECTED') => action.run(
    () => rpc('ads_admin_review_campaign', { p_campaign_id: item.campaign.id, p_decision: decision, p_note: note.trim() || null }),
    t(`admin.review.recorded.${decision}`),
  );
  const needsVerification = item.account.high_risk && !['BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED'].includes(item.account.verification_level);
  const contextLabels = Object.fromEntries((bootstrap?.config.contexts ?? []).map((c) => [c.code, c.label]));
  const budget = item.campaign.budget_type === 'DAILY'
    ? t('common.perDayShort', { amount: formatMoney(item.campaign.budget_cents) })
    : formatMoney(item.campaign.budget_cents);
  return (
    <Card title={item.campaign.name} actions={<span className="text-xs text-ads-muted">{t('admin.review.opened', { date: formatDate(item.opened_at, true) })}</span>}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 text-sm">
          <p><span className="text-ads-muted">{t('admin.review.advertiser')}</span> <span className="font-bold text-ads-text">{item.account.name}</span> · {ADVERTISER_TYPES[item.account.advertiser_type]} · {VERIFICATION_LABELS[item.account.verification_level]}</p>
          <p><span className="text-ads-muted">{t('admin.review.objective')}</span> {OBJECTIVES.find((o) => o.code === item.campaign.objective)?.label} · {budget} · {formatDate(item.campaign.start_at)} – {formatDate(item.campaign.end_at)}</p>
          <p><span className="text-ads-muted">{t('admin.review.placements')}</span> {item.ad_set?.placement_mode === 'AUTO'
            ? t('detail.placementsAuto', { placements: (bootstrap?.config.placements ?? []).filter((p) => p.bookable).map((p) => placementLabel(p.code)).join(', ') || '—' })
            : item.ad_set?.placements.map((p) => placementLabel(p)).join(', ')} · {item.ad_set?.billing_event} {t('detail.maxBid', { amount: formatMoney(item.ad_set?.bid_cents ?? 0) })}</p>
          <p><span className="text-ads-muted">{t('admin.review.targeting')}</span> {targetingSentence(item.ad_set?.targeting as Targeting | undefined, contextLabels)}</p>
          {item.requires_senior && (
            <Notice tone="info">
              {item.flags.review.length
                ? t('admin.review.seniorFlags', { flags: item.flags.review.map(policyFlagLabel).join(', ') })
                : t('admin.review.seniorHighRisk')}
            </Notice>
          )}
          {needsVerification && <Notice>{t('admin.review.mustVerify')}</Notice>}
          <ul className="space-y-1">
            {item.creatives.map((c) => (
              <li key={c.id} className="break-all text-xs text-ads-text-2">{t('admin.review.destination', { url: c.destination_url })}</li>
            ))}
          </ul>
          <Field label={t('admin.review.note')} htmlFor={`note-${item.case_id}`} hint={t('admin.review.noteHint')}>
            <textarea id={`note-${item.case_id}`} className="ads-textarea" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ads-btn-primary" disabled={action.busy || (item.requires_senior && !isAdmin) || needsVerification} onClick={() => decide('APPROVED')}>{t('admin.approve')}</button>
            <button type="button" className="ads-btn" disabled={action.busy || (item.requires_senior && !isAdmin) || needsVerification} onClick={() => decide('LIMITED')}>{t('admin.review.approveLimited')}</button>
            <button type="button" className="ads-btn" disabled={action.busy} onClick={() => decide('REJECTED')}>{t('admin.reject')}</button>
          </div>
          {action.message && <p className="text-sm text-ads-text">{action.message}</p>}
          <ErrorNote message={action.error} />
        </div>
        <div className="space-y-4">
          {item.creatives.map((c) => <AdPreview key={c.id} creative={c} advertiser={item.account.name} />)}
        </div>
      </div>
    </Card>
  );
}

function AdReportItem({ item, onDone }: { item: NonNullable<Queue['ad_reports']>[number]; onDone(): void }) {
  const { t, tn } = useAdsT();
  const [note, setNote] = useState('');
  const action = useAction(onDone);
  const reasons = (item.reasons ?? []).filter((r): r is (typeof REPORT_REASONS)[number] => (REPORT_REASONS as readonly string[]).includes(r));
  const resolve = (decision: 'DISMISS' | 'REMOVE_AD') => {
    if (decision === 'REMOVE_AD' && !window.confirm(t('admin.reports.removeConfirm'))) return;
    action.run(
      () => rpc('ads_admin_resolve_report', { p_unit_id: item.unit_id, p_action: decision, p_note: note.trim() || null }),
      t(decision === 'REMOVE_AD' ? 'admin.reports.removed' : 'admin.reports.dismissed'),
    );
  };
  return (
    <Card title={item.creative.headline} actions={<span className="text-xs text-ads-muted">{t('admin.reports.firstAt', { date: formatDate(item.first_at, true) })}</span>}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 text-sm">
          <p className="font-bold text-ads-text">{tn('admin.reports.count', item.reports)}</p>
          <p><span className="text-ads-muted">{t('admin.review.advertiser')}</span> <span className="font-bold text-ads-text">{item.account.name}</span> · {VERIFICATION_LABELS[item.account.verification_level]}</p>
          <p><span className="text-ads-muted">{t('admin.reports.campaign')}</span> {item.campaign.name}</p>
          <p><span className="text-ads-muted">{t('admin.reports.reasons')}</span> {reasons.map((r) => t(`admin.reports.reason.${r}`)).join(', ') || '—'}</p>
          {item.details && item.details.length > 0 && (
            <div>
              <p className="text-ads-muted">{t('admin.reports.details')}</p>
              {/* What reporters wrote: rendered as text, never as markup. */}
              <ul className="mt-1 space-y-1">
                {item.details.map((detail, index) => <li key={index} className="whitespace-pre-wrap break-words text-ads-text-2">{detail}</li>)}
              </ul>
            </div>
          )}
          <p className="text-xs text-ads-muted">{t('admin.reports.privacy')}</p>
          <Field label={t('admin.reports.note')} htmlFor={`rnote-${item.unit_id}`} hint={t('admin.reports.noteHint')}>
            <textarea id={`rnote-${item.unit_id}`} className="ads-textarea" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ads-btn-primary" disabled={action.busy || note.trim().length < 5} onClick={() => resolve('REMOVE_AD')}>{t('admin.reports.remove')}</button>
            <button type="button" className="ads-btn" disabled={action.busy} onClick={() => resolve('DISMISS')}>{t('admin.reports.dismiss')}</button>
          </div>
          {action.message && <p className="text-sm text-ads-text">{action.message}</p>}
          <ErrorNote message={action.error} />
        </div>
        <div>
          <AdPreview creative={item.creative} advertiser={item.account.name} />
        </div>
      </div>
    </Card>
  );
}

function VerificationItem({ item, onDone }: { item: Queue['verifications'][number]; onDone(): void }) {
  const { t } = useAdsT();
  const [note, setNote] = useState('');
  const action = useAction(onDone);
  return (
    <Card title={`${item.account.name} → ${VERIFICATION_LABELS[item.requested_level]}`}>
      <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-ads-muted">{t('verification.legalName')}</dt><dd className="text-ads-text">{item.legal_name}</dd></div>
        <div><dt className="text-ads-muted">{t('verification.registration')}</dt><dd className="text-ads-text">{item.registration_number ?? '—'}</dd></div>
        <div><dt className="text-ads-muted">{t('verification.website')}</dt><dd className="break-all text-ads-text">{item.website_url ?? '—'}</dd></div>
        <div><dt className="text-ads-muted">{t('admin.verify.country')}</dt><dd className="text-ads-text">{item.country_code}</dd></div>
        <div><dt className="text-ads-muted">{t('col.type')}</dt><dd className="text-ads-text">{ADVERTISER_TYPES[item.account.advertiser_type]}</dd></div>
        <div><dt className="text-ads-muted">{t('admin.verify.requested')}</dt><dd className="text-ads-text">{formatDate(item.created_at, true)}</dd></div>
      </dl>
      <Field label={t('admin.verify.note')} htmlFor={`vnote-${item.id}`}><input id={`vnote-${item.id}`} className="ads-input" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="mt-3 flex gap-2">
        <button type="button" className="ads-btn-primary" disabled={action.busy} onClick={() => action.run(() => rpc('ads_admin_review_verification', { p_verification_id: item.id, p_approve: true, p_note: note || null }), t('admin.verify.approved'))}>{t('admin.approve')}</button>
        <button type="button" className="ads-btn" disabled={action.busy} onClick={() => action.run(() => rpc('ads_admin_review_verification', { p_verification_id: item.id, p_approve: false, p_note: note }), t('admin.verify.rejected'))}>{t('admin.reject')}</button>
      </div>
      <ErrorNote message={action.error} />
    </Card>
  );
}

function AccountsTool({ isAdmin }: { isAdmin: boolean }) {
  const { t } = useAdsT();
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const results = useRpc<Array<{ id: string; name: string; advertiser_type: string; tier: string; verification_level: string; available_cents: number; reserved_cents: number }>>(
    'ads_admin_search_accounts', { p_query: submitted, p_limit: 25 });
  const [selected, setSelected] = useState<string | null>(null);
  const [level, setLevel] = useState('SUSPENDED');
  const [tier, setTier] = useState('business');
  const [money, setMoney] = useState({ type: 'CREDIT', direction: 1, amount: '', reason: '' });
  const [moneyKey, setMoneyKey] = useState(() => randomUrlToken(18));
  const [reason, setReason] = useState('');
  const action = useAction(() => results.reload());
  const account = results.data?.find((a) => a.id === selected);

  return (
    <div className="space-y-6">
      <Card title={t('admin.accounts.find')}>
        <form className="flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); setSubmitted(query.trim()); }}>
          <input className="ads-input" value={query} maxLength={120} onChange={(e) => setQuery(e.target.value)} placeholder={t('admin.accounts.searchPlaceholder')} aria-label={t('admin.accounts.searchAria')} />
          <button type="submit" className="ads-btn">{t('shell.search')}</button>
        </form>
        <div className="mt-4 overflow-x-auto">
          {results.loading && !results.data ? <Spinner /> : (
            <table className="ads-table">
              <thead><tr><th>{t('verification.advertiser')}</th><th>{t('col.type')}</th><th>{t('verification.plan')}</th><th>{t('nav.verification')}</th><th className="num">{t('balance.available')}</th><th className="num">{t('billing.reserved')}</th></tr></thead>
              <tbody>
                {(results.data ?? []).map((a) => (
                  <tr key={a.id} className={selected === a.id ? 'bg-ads-surface-2' : ''}>
                    <td><button type="button" className="font-bold text-ads-text hover:underline" onClick={() => setSelected(a.id)}>{a.name}</button></td>
                    <td>{ADVERTISER_TYPES[a.advertiser_type]}</td><td>{t(`plan.${a.tier}`)}</td><td>{VERIFICATION_LABELS[a.verification_level]}</td>
                    <td className="num">{formatMoney(a.available_cents)}</td><td className="num">{formatMoney(a.reserved_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {account && (
        <Card title={t('admin.accounts.manage', { name: account.name })}>
          {!isAdmin ? <p className="text-sm text-ads-muted">{t('admin.accounts.needsAdmin')}</p> : (
            <div className="space-y-6">
              <Field label={t('admin.accounts.reason')} htmlFor="adm-reason">
                <input id="adm-reason" className="ads-input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <div className="flex flex-wrap items-end gap-2">
                <Field label={t('admin.accounts.level')} htmlFor="adm-level">
                  <select id="adm-level" className="ads-select" value={level} onChange={(e) => setLevel(e.target.value)}>
                    {Object.entries(VERIFICATION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <button type="button" className="ads-btn" disabled={action.busy} onClick={() => window.confirm(t('admin.accounts.levelConfirm', { name: account.name, level: VERIFICATION_LABELS[level] })) && action.run(
                  () => rpc('ads_admin_set_account_level', { p_account_id: account.id, p_level: level, p_note: reason }), t('admin.accounts.levelUpdated'))}>{t('admin.accounts.applyLevel')}</button>
                <Field label={t('verification.plan')} htmlFor="adm-tier">
                  <select id="adm-tier" className="ads-select" value={tier} onChange={(e) => setTier(e.target.value)}>
                    <option value="basic">{t('admin.accounts.planBasic')}</option><option value="business">{t('plan.business')}</option><option value="enterprise">{t('plan.enterprise')}</option>
                  </select>
                </Field>
                <button type="button" className="ads-btn" disabled={action.busy} onClick={() => action.run(() => rpc('ads_admin_set_tier', { p_account_id: account.id, p_tier: tier }), t('admin.accounts.planUpdated'))}>{t('admin.accounts.applyPlan')}</button>
              </div>
              <div className="flex flex-wrap items-end gap-2 border-t border-ads-border pt-5">
                <Field label={t('admin.money.label')} htmlFor="adm-money-type">
                  <select id="adm-money-type" className="ads-select" value={`${money.type}:${money.direction}`}
                    onChange={(e) => { const [type, direction] = e.target.value.split(':'); setMoney({ ...money, type, direction: Number(direction) }); }}>
                    <option value="CREDIT:1">{t('admin.money.credit')}</option>
                    <option value="ADJUSTMENT:1">{t('admin.money.adjustmentPlus')}</option>
                    <option value="ADJUSTMENT:-1">{t('admin.money.adjustmentMinus')}</option>
                    <option value="REFUND:1">{t('admin.money.refund')}</option>
                  </select>
                </Field>
                <Field label={t('admin.money.amount')} htmlFor="adm-amount"><input id="adm-amount" className="ads-input w-32" inputMode="decimal" value={money.amount} onChange={(e) => setMoney({ ...money, amount: e.target.value })} /></Field>
                <button type="button" className="ads-btn-primary" disabled={action.busy} onClick={() => {
                  const cents = parseMoneyToCents(money.amount);
                  if (!cents) return;
                  const kind = `${LEDGER_LABELS[money.type] ?? money.type}${money.type === 'ADJUSTMENT' ? (money.direction > 0 ? ' +' : ' −') : ''}`;
                  if (!window.confirm(t('admin.money.confirm', { kind, amount: formatMoney(cents), name: account.name }))) return;
                  action.run(async () => {
                    await rpc('ads_admin_money', { p_account_id: account.id, p_type: money.type, p_direction: money.direction, p_amount_cents: cents, p_reason: reason, p_idempotency_key: moneyKey });
                    setMoneyKey(randomUrlToken(18));
                  }, t('admin.money.recorded'));
                }}>{t('admin.money.record')}</button>
              </div>
              <p className="ads-hint">{t('admin.money.refundHint')}</p>
            </div>
          )}
          {action.message && <p className="mt-3 text-sm text-ads-text">{action.message}</p>}
          <ErrorNote message={action.error} />
        </Card>
      )}
    </div>
  );
}

function BillingCase({ item, onDone }: { item: Queue['billing_cases'][number]; onDone(): void }) {
  const { t } = useAdsT();
  const [note, setNote] = useState('');
  const action = useAction(onDone);
  return (
    <li className="flex flex-col gap-2 py-3">
      <p className="text-sm text-ads-text"><span className="font-bold">{item.account.name}</span> · {formatDate(item.created_at, true)}</p>
      <p className="text-sm text-ads-text-2">{item.note}</p>
      <div className="flex gap-2">
        <input className="ads-input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t('admin.cases.resolutionNote')} aria-label={t('admin.cases.resolutionNote')} />
        <button type="button" className="ads-btn" disabled={action.busy} onClick={() => action.run(() => rpc('ads_admin_resolve_case', { p_case_id: item.id, p_note: note }), t('admin.cases.resolved'))}>{t('admin.cases.resolve')}</button>
      </div>
      <ErrorNote message={action.error} />
    </li>
  );
}

/** The reads of ads_admin_list_manual_deposits, as useRpc returns them. */
interface TransferQueue { data: AdminManualDeposits | null; error: string | null; loading: boolean; reload(): void }

/**
 * One bank-transfer request. Staff add the funds only for what they VERIFIED arriving, so the form
 * asks for the amount received, its currency, who paid and (from the configured amount, which only
 * the database knows) the verified bank claim; the database refuses what does not match. The
 * confirm button says "Add funds", never "payment received": it posts a ledger entry.
 */
function TransferItem({ item, isAdmin, onResolved, evidence }: { item: AdminManualDepositRow; isAdmin: boolean; onResolved(message: string): void; evidence: ReactNode }) {
  const { t } = useAdsT();
  const [received, setReceived] = useState(centsToInput(item.amount_cents));
  const [currency, setCurrency] = useState(item.currency);
  const [payer, setPayer] = useState('');
  const [claim, setClaim] = useState('');
  const [note, setNote] = useState('');
  const [invalid, setInvalid] = useState(false);
  // One key per request: a retry after a lost answer replays the same confirmation instead of adding the funds twice.
  const [idempotencyKey] = useState(() => randomUrlToken(18));
  // The request leaves the queue once it is handled, so the outcome is said by the section, not by this row.
  const action = useAction();

  function confirm() {
    const cents = parseMoneyToCents(received);
    const trimmedClaim = claim.trim();
    const valid = cents !== null && cents > 0 && cents <= item.amount_cents && /^[A-Za-z]{3}$/.test(currency.trim())
      && payer.trim().length > 0 && (!trimmedClaim || isUuid(trimmedClaim));
    setInvalid(!valid);
    if (!valid) return;
    action.run(async () => {
      await adminConfirmManualDeposit({
        depositId: item.id, idempotencyKey, receivedCents: cents, receivedCurrency: currency.trim().toUpperCase(), payerReference: payer.trim(),
        paymentClaimId: trimmedClaim || undefined, note: note.trim() || undefined,
      });
      onResolved(t('admin.manual.confirmed'));
    }, '');
  }

  function reject() {
    action.run(async () => {
      await adminRejectManualDeposit(item.id, note.trim());
      onResolved(t('admin.manual.rejected'));
    }, '');
  }

  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-ads-text"><span className="font-bold">{item.account_name}</span> · {item.requester_name ?? '—'}</p>
        <p className="text-sm font-bold text-ads-text">{formatMoney(item.amount_cents, item.currency)}</p>
      </div>
      <p className="text-xs text-ads-muted">
        {t('admin.manual.reference')}: <span className="select-all font-mono">{item.reference}</span> · {formatDate(item.created_at, true)}
      </p>
      {evidence}
      {!isAdmin ? <p className="text-sm text-ads-muted">{t('admin.accounts.needsAdmin')}</p> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t('admin.manual.received')} htmlFor={`tr-received-${item.id}`}>
              <input id={`tr-received-${item.id}`} className="ads-input w-36" inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} />
            </Field>
            <Field label={t('admin.manual.currency')} htmlFor={`tr-currency-${item.id}`}>
              <input id={`tr-currency-${item.id}`} className="ads-input w-24 uppercase" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value)} />
            </Field>
            <div className="min-w-[14rem] flex-1">
              <Field label={t('admin.manual.payer')} htmlFor={`tr-payer-${item.id}`}>
                <input id={`tr-payer-${item.id}`} className="ads-input" maxLength={200} value={payer} onChange={(e) => setPayer(e.target.value)} />
              </Field>
            </div>
          </div>
          <Field label={t('admin.manual.claim')} htmlFor={`tr-claim-${item.id}`} hint={t('admin.manual.claimHint')}>
            <input id={`tr-claim-${item.id}`} className="ads-input font-mono" maxLength={36} value={claim} onChange={(e) => setClaim(e.target.value)} />
          </Field>
          <Field label={t('admin.manual.note')} htmlFor={`tr-note-${item.id}`}>
            <input id={`tr-note-${item.id}`} className="ads-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ads-btn-primary" disabled={action.busy} onClick={confirm}>{t('admin.manual.confirm')}</button>
            <button type="button" className="ads-btn" disabled={action.busy || note.trim().length < 5} onClick={reject}>{t('admin.manual.reject')}</button>
          </div>
          <ErrorNote message={invalid ? t('admin.manual.invalid') : action.error} />
        </div>
      )}
    </li>
  );
}

function TransfersSection({ isAdmin, queue }: { isAdmin: boolean; queue: TransferQueue }) {
  const { t } = useAdsT();
  const items = queue.data?.items ?? [];
  const [outcome, setOutcome] = useState<string | null>(null);
  // Part of the HA- reference as it reads on the bank statement, the account or who asked.
  const [search, setSearch] = useState('');
  const shown = items.filter((item) => matchesPaymentSearch(search, item.reference, item.account_name, item.requester_name));
  // The bank-transfer evidence of the requests on screen (date, time, place, selfie); every read is recorded.
  const evidence = useAdsTransferEvidence(shown.map((item) => item.reference));
  return (
    <>
      <Notice>{t('admin.manual.rule')}</Notice>
      {outcome && <Notice tone="info">{outcome}</Notice>}
      <ErrorNote message={queue.error} onRetry={queue.reload} />
      {queue.loading && !queue.data ? <Spinner /> : null}
      {queue.data && (items.length ? (
        <Card title={t('admin.manual.title')}>
          <input type="search" className="ads-input" value={search} maxLength={120} onChange={(e) => setSearch(e.target.value)}
            placeholder={t('admin.manual.search')} aria-label={t('admin.manual.search')} />
          {!shown.length ? <EmptyState title={t('admin.manual.noMatch')} /> : (
          <ul className="divide-y divide-ads-border">
            {shown.map((item) => (
              <TransferItem key={item.id} item={item} isAdmin={isAdmin} onResolved={(message) => { setOutcome(message); queue.reload(); }}
                evidence={<AdsTransferEvidence reference={item.reference} state={evidence.stateOf(item.reference)} onChanged={evidence.reload} />} />
            ))}
          </ul>
          )}
        </Card>
      ) : <Card><EmptyState title={t('admin.manual.empty')} /></Card>)}
    </>
  );
}

function PolicySection({ isAdmin }: { isAdmin: boolean }) {
  const { t } = useAdsT();
  const [domain, setDomain] = useState('');
  const [reason, setReason] = useState('');
  const action = useAction();
  return (
    <div className="space-y-4">
      <Card title={t('help.policy.title')} description={t('admin.policy.description')}>
        <ul className="grid gap-3 text-sm text-ads-text-2 md:grid-cols-2">
          {(['prohibited', 'senior', 'verification', 'destinations'] as const).map((key) => (
            <li key={key}><span className="font-bold text-ads-text">{t(`admin.policy.${key}.title`)}</span> {t(`admin.policy.${key}.body`)}</li>
          ))}
        </ul>
      </Card>
      <Card title={t('admin.policy.blockTitle')} description={t('admin.policy.blockDescription')}>
        {!isAdmin ? <Notice>{t('admin.policy.needsAdmin')}</Notice> : (
          <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e: FormEvent) => {
            e.preventDefault();
            action.run(async () => { await rpc('ads_admin_block_domain', { p_domain: domain, p_reason: reason }); setDomain(''); setReason(''); }, t('admin.policy.blocked'));
          }}>
            <Field label={t('admin.policy.domain')} htmlFor="blk-domain"><input id="blk-domain" className="ads-input" value={domain} maxLength={253} onChange={(e) => setDomain(e.target.value)} placeholder="scam-visas.example" required /></Field>
            <Field label={t('admin.policy.reason')} htmlFor="blk-reason"><input id="blk-reason" className="ads-input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
            <button type="submit" className="ads-btn-primary" disabled={action.busy}>{t('admin.policy.block')}</button>
          </form>
        )}
        {action.message && <p className="mt-3 text-sm text-ads-text">{action.message}</p>}
        <ErrorNote message={action.error} />
      </Card>
    </div>
  );
}

function SystemSection({ isAdmin }: { isAdmin: boolean }) {
  const { t } = useAdsT();
  const settings = useRpc<Setting[]>('ads_admin_settings', {});
  const action = useAction(() => settings.reload());
  const list = settings.data ?? [];
  const flags = list.filter((s) => typeof s.value === 'boolean');
  const limits = list.filter((s) => typeof s.value !== 'boolean');

  function toggle(s: Setting) {
    const next = !s.value;
    if (next && s.key === 'ads.enabled' && !window.confirm(t('admin.system.enableConfirm'))) return;
    action.run(() => rpc('ads_admin_update_setting', { p_key: s.key, p_value: next }), t(next ? 'admin.system.turnedOn' : 'admin.system.turnedOff', { key: s.key }));
  }

  return (
    <div className="space-y-4">
      {!isAdmin && <Notice>{t('admin.system.needsAdmin')}</Notice>}
      <ErrorNote message={settings.error ?? action.error} onRetry={settings.error ? settings.reload : undefined} />
      {action.message && <Notice tone="info">{action.message}</Notice>}
      {settings.loading && !settings.data ? <Spinner /> : (
        <>
          <Card title={t('admin.system.flags')} flush description={t('admin.system.flagsDescription')}>
            <div className="overflow-x-auto">
              <table className="ads-table">
                <thead><tr><th>{t('admin.system.flag')}</th><th>{t('admin.system.description')}</th><th>{t('col.updated')}</th><th className="w-28">{t('admin.system.state')}</th></tr></thead>
                <tbody>
                  {flags.map((s) => {
                    // A placement that has not shipped stays locked off; one that is on can always be switched off.
                    const locked = DELIVERY_FLAGS.has(s.key) && !SHIPPED_DELIVERY_FLAGS.has(s.key) && s.value !== true;
                    return (
                      <tr key={s.key}>
                        <td className="whitespace-nowrap font-mono text-xs text-ads-text">{s.key}</td>
                        <td className="text-xs">{settingDescription(s.key, s.description)}{locked && <span className="block text-ads-muted">{t('builder.placementLater')}</span>}</td>
                        <td className="whitespace-nowrap text-xs">{formatDate(s.updated_at)}</td>
                        <td>
                          <button type="button" className="ads-chip" aria-pressed={s.value === true} aria-label={`${s.key}: ${s.value ? t('admin.system.on') : t('admin.system.off')}`}
                            disabled={!isAdmin || action.busy || locked} onClick={() => toggle(s)}>
                            {s.value ? t('admin.system.on') : t('admin.system.off')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title={t('admin.system.limits')} flush description={t('admin.system.limitsDescription')}>
            <div className="overflow-x-auto">
              <table className="ads-table">
                <thead><tr><th>{t('admin.system.setting')}</th><th>{t('admin.system.description')}</th><th className="w-36">{t('admin.system.value')}</th></tr></thead>
                <tbody>
                  {limits.map((s) => (
                    <tr key={s.key}>
                      <td className="whitespace-nowrap font-mono text-xs text-ads-text">{s.key}</td>
                      <td className="text-xs">{settingDescription(s.key, s.description)}</td>
                      <td>
                        <input className="ads-input w-28" inputMode="numeric" defaultValue={String(s.value)} disabled={!isAdmin || action.busy} aria-label={s.key}
                          onBlur={(e) => {
                            const next = Number(e.target.value);
                            if (Number.isSafeInteger(next) && next !== s.value) action.run(() => rpc('ads_admin_update_setting', { p_key: s.key, p_value: next }), t('admin.system.updated', { key: s.key }));
                          }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

export function Admin() {
  useCrumb(null);
  const { bootstrap } = useAds();
  const { t, tn } = useAdsT();
  const [params, setParams] = useSearchParams();
  const requested = params.get('section') as Section | null;
  const section: Section = SECTIONS.some((s) => s.id === requested && !s.disabled) ? requested as Section : 'overview';
  const isStaff = Boolean(bootstrap?.access.is_staff);
  const queue = useRpc<Queue>('ads_admin_queue', isStaff ? {} : null);
  // Read once for both the overview line and the tab. Until the database function exists (or while
  // the bank-transfer switch is off) the list is empty and a failed read shows only inside the tab.
  const transfers = useRpc<AdminManualDeposits>('ads_admin_list_manual_deposits', isStaff ? { p_status: 'PENDING', p_limit: 50 } : null);
  if (!isStaff) return <EmptyState title={t('admin.notAvailable')} body={t('admin.staffOnly')} />;
  const isAdmin = Boolean(bootstrap?.access.is_ads_admin);
  const q = queue.data;
  const go = (id: Section) => setParams(id === 'overview' ? {} : { section: id });
  const reports = q?.ad_reports ?? [];
  const pendingTransfers = transfers.data?.pending_total ?? 0;
  const counts: Partial<Record<Section, number>> = {
    reviews: q?.campaigns.length, reports: reports.length, verification: q?.verifications.length, billing: q?.billing_cases.length, transfers: pendingTransfers,
  };
  const needsQueue = section === 'overview' || section === 'reviews' || section === 'reports' || section === 'verification' || section === 'billing';
  const settings = bootstrap?.config.settings ?? {};
  const livePlacements = Object.entries(FLAG_PLACEMENT).filter(([flag]) => settings[flag] === true).map(([, code]) => placementLabel(code));

  return (
    <>
      <PageHeader eyebrow={t('user.roleStaff')} title={t('nav.admin')} description={t('admin.description')} />
      <div className="grid gap-4 lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        <nav aria-label={t('admin.sectionsAria')} className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
          {SECTIONS.map(({ id, icon: Icon, disabled }) => (
            <button key={id} type="button" className={`ads-nav-link shrink-0 ${section === id ? 'active' : ''}`} aria-current={section === id ? 'page' : undefined}
              disabled={Boolean(disabled)} title={disabled ? t('admin.section.riskLater') : undefined} onClick={() => go(id)}>
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1 truncate text-left">{t(`admin.section.${id}`)}</span>
              {counts[id] ? <span className="rounded bg-ads-surface-2 px-1.5 text-[11px] font-bold text-ads-text">{counts[id]}</span> : null}
              {disabled && <span className="hidden text-[10px] font-semibold uppercase text-ads-muted xl:inline">{t('admin.later')}</span>}
            </button>
          ))}
        </nav>

        <div className="min-w-0 space-y-4">
          {needsQueue && <ErrorNote message={queue.error} onRetry={queue.reload} />}
          {needsQueue && queue.loading && !q ? <Spinner /> : null}

          {section === 'overview' && q && (
            <>
              <section aria-label={t('admin.overview.queues')} className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <MetricCard label={t('admin.overview.toReview')} value={q.campaigns.length} />
                <MetricCard label={t('admin.overview.senior')} value={q.campaigns.filter((c) => c.requires_senior).length} />
                <MetricCard label={t('admin.overview.adReports')} value={reports.length} />
                <MetricCard label={t('admin.overview.verifications')} value={q.verifications.length} />
                <MetricCard label={t('admin.overview.billingCases')} value={q.billing_cases.length} />
              </section>
              {pendingTransfers > 0 && (
                <Notice tone="info">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    {tn('admin.manual.pending', pendingTransfers)}
                    <button type="button" className="ads-btn" onClick={() => go('transfers')}>{t('admin.section.transfers')}</button>
                  </span>
                </Notice>
              )}
              <Card title={t('admin.overview.delivery')}>
                <p className="text-sm font-semibold text-ads-text">
                  {livePlacements.length ? t('admin.overview.deliveryLive', { placements: livePlacements.join(', ') }) : t('admin.overview.deliveryOff')}
                </p>
                <p className="mt-1 text-sm text-ads-text-2">{t('admin.overview.deliveryBody')}</p>
              </Card>
              <Card title={t('admin.overview.access')}>
                <p className="text-sm text-ads-text-2">{isAdmin ? t('admin.overview.accessAdmin') : t('admin.overview.accessReviewer')}</p>
              </Card>
            </>
          )}
          {section === 'reviews' && q && (q.campaigns.length
            ? q.campaigns.map((item) => <ReviewItem key={item.case_id} item={item} isAdmin={isAdmin} onDone={queue.reload} />)
            : <Card><EmptyState title={t('admin.reviews.emptyTitle')} body={t('admin.reviews.emptyBody')} /></Card>)}
          {section === 'reports' && q && (reports.length
            ? reports.map((item) => <AdReportItem key={item.unit_id} item={item} onDone={queue.reload} />)
            : <Card><EmptyState title={t('admin.reports.emptyTitle')} body={t('admin.reports.emptyBody')} /></Card>)}
          {section === 'verification' && q && (q.verifications.length
            ? q.verifications.map((item) => <VerificationItem key={item.id} item={item} onDone={queue.reload} />)
            : <Card><EmptyState title={t('admin.verify.empty')} /></Card>)}
          {section === 'advertisers' && <AccountsTool isAdmin={isAdmin} />}
          {section === 'billing' && q && (
            <>
              <Notice>{t('admin.cases.refundNotice')}</Notice>
              {q.billing_cases.length ? (
                <Card title={t('admin.overview.billingCases')}>
                  <ul className="divide-y divide-ads-border">
                    {q.billing_cases.map((c) => <BillingCase key={c.id} item={c} onDone={queue.reload} />)}
                  </ul>
                </Card>
              ) : <Card><EmptyState title={t('admin.cases.emptyTitle')} body={t('admin.cases.emptyBody')} /></Card>}
            </>
          )}
          {section === 'transfers' && <TransfersSection isAdmin={isAdmin} queue={transfers} />}
          {section === 'policy' && <PolicySection isAdmin={isAdmin} />}
          {section === 'system' && <SystemSection isAdmin={isAdmin} />}
        </div>
      </div>
    </>
  );
}
