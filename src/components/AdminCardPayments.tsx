import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CreditCard, Loader2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { localeTag } from '../lib/i18n/language';
import { fillCopy } from '../lib/bookingTime';
import {
  CHECKOUT_STATUSES,
  PAYMENT_PURPOSES,
  type AdminEventRow,
  type AdminItemRow,
  type AdminPaymentRow,
  type AdminStateResponse,
  type AdminWriteResult,
  type CardMode,
  type CheckoutStatus,
  type CreditsAction,
  type PaymentPurpose,
} from '../lib/paymentContract';
import {
  getPaymentsAdminState,
  listAdminEvents,
  listAdminPayments,
  recheckPayment,
  refundPayment,
  resolvePayment,
  resolveRefund,
  setCardItems,
  setCardSwitch,
} from '../lib/paymentsAdminClient';
import { DashCard, DashTabs } from '../dashboard/DashKit';
import { SecurityCodeGate } from './console/SecurityCodeGate';
import { CHECKOUT_STATUS_KEYS, EVENT_STATUS_KEYS, PROVIDER_STATUS_KEYS, providerCodeLabel, reviewReasonLabel } from './adminCardLabels';
import '../dashboard/finance.css';

/** The security code that guards every money-moving action of this panel (checked in the database). */
const SECURITY_KEY = 'card_payments';
/** Red beyond one hour for a payment HandyPay took but we have not applied, and beyond a day for a row waiting for staff. */
const PAID_UNCONFIRMED_RED_MINUTES = 60;
const REVIEW_RED_MINUTES = 1440;
/** The health poll runs every 15 minutes and the gate closes card after 75: red from an hour, while there is still time to act. */
const HEALTH_STALE_RED_MINUTES = 60;
const PAGE_SIZE = 25;
const MIN_AGE_HOURS_MAX = 720;
const NOTE_MIN = 5;
const NOTE_MAX = 500;

const MODES: readonly CardMode[] = ['off', 'admin', 'on'];
const MODE_LABELS: Record<CardMode, string> = { off: 'adminCardModeOff', admin: 'adminCardModeAdmin', on: 'adminCardModeOn' };
const PURPOSE_LABELS: Record<PaymentPurpose, string> = {
  credit_pack: 'adminCardPurposePacks', ai_plan: 'adminCardPurposePlans', ad_deposit: 'adminCardPurposeAds',
  // HIMMIH Business: switched on here and nowhere else (the Business plans and Panfilo.ai credits have no per-item switch).
  business_plan: 'adminCardPurposeBusinessPlans', business_credits: 'adminCardPurposeBusinessCredits',
  service_booking: 'adminCardPurposeServiceBooking',
};
const ITEM_PURPOSES: readonly AdminItemRow['purpose'][] = ['credit_pack', 'ai_plan'];

type PaymentFilter = 'all' | 'review' | 'superseded' | 'unknown_refund';
const PAYMENT_FILTERS: readonly PaymentFilter[] = ['all', 'review', 'superseded', 'unknown_refund'];
const PAYMENT_FILTER_LABELS: Record<PaymentFilter, string> = {
  all: 'adminCardPayments', review: 'adminCardNeedsReview', superseded: 'adminCardSuperseded', unknown_refund: 'adminCardUnknownRefunds',
};
type EventFilter = 'failed' | 'unmatched' | 'ignored';
const EVENT_FILTERS: readonly EventFilter[] = ['failed', 'unmatched', 'ignored'];

// --- What needs a person ------------------------------------------------------------------------

/**
 * What is wrong, in one place for the panel and for the console home. Every field is "how many" or
 * "is it", so a screen can colour it red without knowing the rules: a count above zero, a provider
 * that cannot be trusted, an age past its limit.
 */
export interface CardAttention {
  providerDown: boolean;
  webhookInactive: boolean;
  previousSecretSet: boolean;
  review: number;
  failedEvents: number;
  unusableDeliveries: number;
  unknownRefunds: number;
  /** Cancellations HandyPay never took: a member may still be billed. */
  failedTasks: number;
  /** Card is switched on but the provider has not been checked for an hour (or ever): the gate is about to close, or has. */
  healthStale: boolean;
  paidUnconfirmedLate: boolean;
  reviewLate: boolean;
  /** True when anything above needs a person: the console home shows its card only then. */
  any: boolean;
}

export function cardAttention(state: AdminStateResponse, nowMs: number = Date.now()): CardAttention {
  const { provider, counts, ages, settings } = state;
  const checkedAtMs = provider.checked_at === null ? null : Date.parse(provider.checked_at);
  const attention = {
    providerDown: provider.status === 'down',
    webhookInactive: provider.webhook_active === false,
    previousSecretSet: provider.previous_secret_since !== null,
    review: counts.review,
    failedEvents: counts.failed_events,
    unusableDeliveries: counts.unusable_deliveries_24h,
    unknownRefunds: counts.unknown_refunds,
    failedTasks: counts.failed_tasks,
    // With card off nothing polls and nothing is wrong: the dark deploy must show no alert.
    healthStale: settings.card_mode !== 'off' && (checkedAtMs === null || nowMs - checkedAtMs > HEALTH_STALE_RED_MINUTES * 60_000),
    paidUnconfirmedLate: ages.oldest_paid_unconfirmed_minutes !== null && ages.oldest_paid_unconfirmed_minutes > PAID_UNCONFIRMED_RED_MINUTES,
    reviewLate: ages.oldest_review_minutes !== null && ages.oldest_review_minutes > REVIEW_RED_MINUTES,
  };
  const any = attention.providerDown || attention.webhookInactive || attention.previousSecretSet || attention.paidUnconfirmedLate || attention.reviewLate
    || attention.review > 0 || attention.failedEvents > 0 || attention.unusableDeliveries > 0 || attention.unknownRefunds > 0
    || attention.failedTasks > 0 || attention.healthStale;
  return { ...attention, any };
}

/** The number of minor units a currency's major unit holds (2 for usd, 0 for jpy), read from the browser's own currency table. */
function minorDigits(currency: string, locale: string): number {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase() }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

function formatMinor(amountMinor: number, currency: string, locale: string): string {
  const digits = minorDigits(currency, locale);
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase() }).format(amountMinor / 10 ** digits);
  } catch {
    return `${amountMinor} ${currency.toUpperCase()}`;
  }
}

/** "45 min" or "26 h", in the staff member's language. */
function formatAge(minutes: number, locale: string): string {
  const hours = minutes >= 120;
  return new Intl.NumberFormat(locale, { style: 'unit', unit: hours ? 'hour' : 'minute', unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(hours ? minutes / 60 : minutes);
}

/** "12 min" since the provider was last checked, or a dash when it never was. */
function formatLastCheck(checkedAt: string | null, locale: string, nowMs: number = Date.now()): string {
  const checkedAtMs = checkedAt === null ? Number.NaN : Date.parse(checkedAt);
  return Number.isNaN(checkedAtMs) ? '-' : formatAge(Math.max(0, Math.round((nowMs - checkedAtMs) / 60_000)), locale);
}

type Translate = (key: string) => string;
/** What SecurityCodeGate reads from an action: a refusal's `reason` becomes its sentence. */
type GateResult = { ok: boolean; reason?: string };

/** The provider problems that must read red, each as a sentence; empty when the provider can be trusted. */
function providerProblems(provider: AdminStateResponse['provider'], t: Translate): string[] {
  const problems: string[] = [];
  if (provider.status === 'down') problems.push(`${t('adminCardHealth')}: ${provider.code === null ? t(PROVIDER_STATUS_KEYS.down) : providerCodeLabel(provider.code, t)}`);
  if (provider.webhook_active === false) problems.push(t('adminCardWebhookInactive'));
  if (provider.previous_secret_since !== null) problems.push(t('adminCardPreviousSecret'));
  return problems;
}

/** One figure in the dashboard's tile. The number is its own span so a red one is not overridden by the tile's own colour. */
function Stat({ label, value, red = false }: { label: string; value: string | number; red?: boolean }) {
  return (
    <div className="dash-tile">
      <span className="dash-tile-label">{label}</span>
      <span className="dash-tile-value"><span className={cn(red && 'text-error')}>{value}</span></span>
    </div>
  );
}

/**
 * The card on the console home that tells whoever opens the console that a payment needs a person, in red
 * text. It reads the panel's state once and says nothing at all when there is nothing to say, when the
 * caller is not allowed to read it (a worker gets a refusal from the server) or when it cannot be read:
 * a home page never grows an error because of this card.
 */
export function CardPaymentsAttention({ href }: { href: string }) {
  const { t, language } = useLanguage();
  const [state, setState] = useState<AdminStateResponse | null>(null);

  useEffect(() => {
    let stale = false;
    getPaymentsAdminState().then((next) => { if (!stale) setState(next); }, () => undefined);
    return () => { stale = true; };
  }, []);

  if (state === null) return null;
  const attention = cardAttention(state);
  if (!attention.any) return null;
  const locale = localeTag(language);
  const lastCheck = formatLastCheck(state.provider.checked_at, locale);
  const lines: { key: string; text: string }[] = providerProblems(state.provider, t).map((text) => ({ key: text, text }));
  const count = (key: string, label: string, value: number) => { if (value > 0) lines.push({ key, text: `${label}: ${value}` }); };
  count('review', t('adminCardNeedsReview'), attention.review);
  count('failed', `${t('adminCardEvents')} · ${t(EVENT_STATUS_KEYS.failed)}`, attention.failedEvents);
  count('unusable', t('adminCardUnusable'), attention.unusableDeliveries);
  count('refunds', t('adminCardUnknownRefunds'), attention.unknownRefunds);
  count('tasks', t('adminCardFailedTasks'), attention.failedTasks);
  if (attention.healthStale) lines.push({ key: 'stale', text: `${t('adminCardLastCheck')}: ${lastCheck}` });
  if (attention.paidUnconfirmedLate && state.ages.oldest_paid_unconfirmed_minutes !== null) {
    lines.push({ key: 'paid', text: `${t('adminCardOldestPaid')}: ${formatAge(state.ages.oldest_paid_unconfirmed_minutes, locale)}` });
  }
  if (attention.reviewLate && state.ages.oldest_review_minutes !== null) {
    lines.push({ key: 'oldest', text: `${t('adminCardOldestReview')}: ${formatAge(state.ages.oldest_review_minutes, locale)}` });
  }

  return (
    <DashCard
      span={12}
      title={t('adminCardTab')}
      action={(
        <Link to={href} className="dash-icon-btn" aria-label={fillCopy(t('dashOpen'), { name: t('adminCardTab') })}>
          <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      )}
    >
      <ul className="dash-rows" role="alert">
        {lines.map((line) => (
          <li key={line.key} className="dash-row"><span className="dash-row-title text-error">{line.text}</span></li>
        ))}
      </ul>
    </DashCard>
  );
}

// --- The switch and the items --------------------------------------------------------------------

interface Draft {
  mode: CardMode;
  purposes: PaymentPurpose[];
  minAge: string;
  /** `purpose:item_id` -> enabled for card, as the staff member has it on screen. */
  items: Record<string, boolean>;
}

const itemKey = (item: Pick<AdminItemRow, 'purpose' | 'item_id'>) => `${item.purpose}:${item.item_id}`;

function draftFrom(state: AdminStateResponse): Draft {
  return {
    mode: state.settings.card_mode,
    purposes: state.settings.card_purposes,
    minAge: String(state.settings.min_account_age_hours),
    items: Object.fromEntries(state.items.map((item) => [itemKey(item), item.enabled])),
  };
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value) => b.includes(value));

interface ItemWrite { purpose: AdminItemRow['purpose']; ids: string[]; enabled: boolean }

interface Changes {
  switchChanged: boolean;
  itemWrites: ItemWrite[];
  minAge: number | null;
  /** Only the master switch going to off: it needs no security code. */
  closeOnly: boolean;
}

/** What saving the draft would send. `minAge` is null when the box is not a whole number of hours the server accepts. */
function changesOf(state: AdminStateResponse, draft: Draft): Changes {
  const minAge = /^\d{1,3}$/.test(draft.minAge.trim()) && Number(draft.minAge) <= MIN_AGE_HOURS_MAX ? Number(draft.minAge) : null;
  const purposesChanged = !sameSet(draft.purposes, state.settings.card_purposes);
  const minAgeChanged = minAge !== state.settings.min_account_age_hours;
  const modeChanged = draft.mode !== state.settings.card_mode;
  const itemWrites: ItemWrite[] = [];
  for (const purpose of ITEM_PURPOSES) {
    for (const enabled of [true, false]) {
      const ids = state.items.filter((item) => item.purpose === purpose && item.enabled !== enabled && draft.items[itemKey(item)] === enabled).map((item) => item.item_id);
      if (ids.length > 0) itemWrites.push({ purpose, ids, enabled });
    }
  }
  return {
    switchChanged: modeChanged || purposesChanged || minAgeChanged,
    itemWrites,
    minAge,
    closeOnly: modeChanged && draft.mode === 'off' && !purposesChanged && !minAgeChanged && itemWrites.length === 0,
  };
}

function SwitchSection({ state, onSaved }: { state: AdminStateResponse; onSaved: () => Promise<void> }) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const locale = localeTag(language);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(state));
  const [busy, setBusy] = useState(false);
  // A double click must not send two writes: the ref closes the door on the first one.
  const inFlight = useRef(false);

  // A fresh read of the server's state replaces whatever was being edited.
  useEffect(() => { setDraft(draftFrom(state)); }, [state]);

  const changes = changesOf(state, draft);
  const dirty = changes.switchChanged || changes.itemWrites.length > 0;
  const valid = changes.minAge !== null;

  const apply = async (code: string | undefined): Promise<GateResult> => {
    // The first press is already being written: a second one in the same frame is not a failure, it is nothing.
    if (inFlight.current) return { ok: true };
    if (changes.minAge === null) return { ok: false, reason: 'error' };
    inFlight.current = true;
    setBusy(true);
    let wrote = false;
    try {
      if (changes.switchChanged) {
        const result: AdminWriteResult = await setCardSwitch({ mode: draft.mode, purposes: draft.purposes, min_account_age_hours: changes.minAge, code });
        if (!result.ok) return result;
        wrote = true;
      }
      for (const write of changes.itemWrites) {
        const result: AdminWriteResult = await setCardItems({ purpose: write.purpose, item_ids: write.ids, enabled: write.enabled, code });
        if (!result.ok) return result;
        wrote = true;
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: 'error' };
    } finally {
      inFlight.current = false;
      setBusy(false);
      // Whatever did land is what the screen must show, also when a later write was refused.
      if (wrote) await onSaved();
    }
  };

  const closeOnly = async () => {
    const result = await apply(undefined);
    if (!result.ok) addToast(t('adminModerationError'), 'error');
  };

  const togglePurpose = (purpose: PaymentPurpose, on: boolean) =>
    setDraft((current) => ({ ...current, purposes: on ? [...current.purposes, purpose] : current.purposes.filter((known) => known !== purpose) }));
  const setItems = (items: AdminItemRow[], enabled: boolean) =>
    setDraft((current) => ({ ...current, items: { ...current.items, ...Object.fromEntries(items.map((item) => [itemKey(item), enabled])) } }));

  return (
    <DashCard title={t('adminCardTab')} index={1}>
      <div className="flex flex-col gap-4">
        <div role="radiogroup" aria-label={t('adminCardTab')} className="fin-chips">
          {MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={draft.mode === mode}
              disabled={busy}
              className={cn('dash-btn', draft.mode === mode && 'dash-btn--ink')}
              onClick={() => setDraft((current) => ({ ...current, mode }))}
            >
              {t(MODE_LABELS[mode])}
            </button>
          ))}
        </div>

        <div className="fin-chips">
          {PAYMENT_PURPOSES.map((purpose) => (
            <label key={purpose} className="inline-flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                className="h-4 w-4 accent-accent"
                checked={draft.purposes.includes(purpose)}
                disabled={busy}
                onChange={(event) => togglePurpose(purpose, event.target.checked)}
              />
              {t(PURPOSE_LABELS[purpose])}
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="dash-field">
            <span className="dash-field-label">{t('adminCardMinAge')}</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={MIN_AGE_HOURS_MAX}
              className="dash-input"
              value={draft.minAge}
              aria-invalid={!valid}
              disabled={busy}
              onChange={(event) => setDraft((current) => ({ ...current, minAge: event.target.value }))}
            />
          </label>
          {/* The engine charges in the currencies the database allows; today that is USD, and it is not editable here. */}
          <span className="dash-chip">{state.settings.card_currencies.map((currency) => currency.toUpperCase()).join(', ')}</span>
        </div>

        {ITEM_PURPOSES.map((purpose) => {
          const group = state.items.filter((item) => item.purpose === purpose);
          if (group.length === 0) return null;
          const eligible = group.filter((item) => item.eligible);
          const allOn = eligible.length > 0 && eligible.every((item) => draft.items[itemKey(item)]);
          return (
            <fieldset key={purpose} className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
              <legend className="dash-field-label">{t('adminCardItems')}</legend>
              <label className="inline-flex items-center gap-2 text-sm font-bold">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-accent"
                  checked={allOn}
                  disabled={busy || eligible.length === 0}
                  onChange={() => setItems(allOn ? group : eligible, !allOn)}
                />
                {t(PURPOSE_LABELS[purpose])}
              </label>
              <ul className="dash-rows">
                {group.map((item) => (
                  <li key={item.item_id} className="dash-row">
                    <label className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-accent"
                        checked={draft.items[itemKey(item)] === true}
                        disabled={busy}
                        aria-label={`${item.name} (${t('adminCardItemOn')})`}
                        onChange={(event) => setItems([item], event.target.checked)}
                      />
                      <span className="dash-row-title">{item.name}</span>
                      {item.amount_minor !== null && <span className="dash-row-desc">{formatMinor(item.amount_minor, item.currency, locale)}</span>}
                    </label>
                    {item.reason !== null && !item.eligible && <span className="dash-row-meta">{item.reason}</span>}
                    {draft.items[itemKey(item)] === true && <span className="dash-chip dash-chip--good">{t('adminCardItemOn')}</span>}
                  </li>
                ))}
              </ul>
            </fieldset>
          );
        })}

        {dirty && valid && (changes.closeOnly ? (
          <div>
            <button type="button" className="dash-btn dash-btn--ink" disabled={busy} onClick={() => void closeOnly()}>
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
              {t('save')}
            </button>
          </div>
        ) : (
          <SecurityCodeGate securityKey={SECURITY_KEY} onConfirm={(code) => apply(code)} confirmLabel={t('save')} busy={busy} />
        ))}
      </div>
    </DashCard>
  );
}

// --- Payments --------------------------------------------------------------------------------------

/** "12.50" or "12,5" in the currency's own number of decimals, as minor units; null when it is not a plain amount. */
function minorFromText(text: string, digits: number): number | null {
  const normalised = text.trim().replace(',', '.');
  const pattern = new RegExp(`^\\d{1,9}(\\.\\d{1,${Math.max(digits, 1)}})?$`);
  if (!pattern.test(normalised) || (digits === 0 && normalised.includes('.'))) return null;
  return Math.round(Number(normalised) * 10 ** digits);
}

type RowPanel = 'refund' | 'resolve' | 'settle_refund' | null;

function PaymentRow({ row, locale, onChanged }: { row: AdminPaymentRow; locale: string; onChanged: () => Promise<void> }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [panel, setPanel] = useState<RowPanel>(null);
  const [credits, setCredits] = useState<CreditsAction>('claw_back_unspent');
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState<'succeeded' | 'rejected'>('succeeded');
  const [amount, setAmount] = useState('');
  // The list does not carry the id of a refund HandyPay never answered; the one just made here does.
  // The refund this session just made and HandyPay never answered, or (after a reload) the one the list names.
  const [unknownRefundId, setUnknownRefundId] = useState<string | null>(null);
  const reconcilableRefundId = unknownRefundId ?? (row.refund_state === 'unknown' ? row.refund_id : null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const digits = minorDigits(row.currency, locale);
  const noteOk = note.trim().length >= NOTE_MIN && note.trim().length <= NOTE_MAX;

  // One write at a time per row: a second click in the same frame must not send a second refund.
  const guard = async (action: () => Promise<GateResult>): Promise<GateResult> => {
    if (inFlight.current) return { ok: true };
    inFlight.current = true;
    setBusy(true);
    try {
      return await action();
    } catch {
      return { ok: false, reason: 'error' };
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const orToast = async (action: () => Promise<GateResult>) => {
    if (!(await guard(action)).ok) addToast(t('adminModerationError'), 'error');
  };

  const reconcile = () => orToast(async () => {
    await recheckPayment({ checkout_id: row.id });
    await onChanged();
    return { ok: true };
  });
  const markHandled = () => orToast(async () => {
    await resolvePayment({ checkout_id: row.id, note: note.trim() });
    setPanel(null);
    setNote('');
    await onChanged();
    return { ok: true };
  });

  const refund = (code: string) => guard(async () => {
    const result = await refundPayment({ checkout_id: row.id, credits_action: credits, code });
    if (!result.ok) return result;
    if (result.state === 'unknown') {
      setUnknownRefundId(result.refund_id);
      setPanel('settle_refund');
    } else {
      setPanel(null);
    }
    await onChanged();
    return { ok: true };
  });

  const settleRefund = (code: string) => guard(async () => {
    const amountMinor = outcome === 'succeeded' ? minorFromText(amount, digits) : undefined;
    if (reconcilableRefundId === null || amountMinor === null || !noteOk) return { ok: false, reason: 'error' };
    const result = await resolveRefund({ refund_id: reconcilableRefundId, outcome, amount_minor: amountMinor, note: note.trim(), code });
    if (!result.ok) return result;
    setUnknownRefundId(null);
    setPanel(null);
    setNote('');
    await onChanged();
    return { ok: true };
  });

  const refundable = (row.status === 'completed' || row.status === 'review') && row.refund_state === null && row.reversed_minor < row.amount_minor;
  const togglePanel = (next: Exclude<RowPanel, null>) => setPanel((current) => (current === next ? null : next));
  const settleReady = outcome === 'rejected' || minorFromText(amount, digits) !== null;

  return (
    <li data-testid={`payment-${row.id}`} className="dash-row dash-row--wrap" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
      <span className="flex flex-wrap items-center justify-between gap-3">
        <span className="dash-row-main">
          <span className="dash-row-title">{row.summary ?? row.id}</span>
          <span className="dash-row-desc">
            {[row.display_name, new Date(row.created_at).toLocaleString(locale)].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className="fin-chips">
          <span className="dash-chip">{formatMinor(row.amount_minor, row.currency, locale)}</span>
          <span className={cn('dash-chip', row.status === 'completed' && 'dash-chip--good')}>{t(CHECKOUT_STATUS_KEYS[row.status])}</span>
          {!row.livemode && <span className="dash-chip">{t('adminCardTestChip')}</span>}
          {row.superseded_request_id !== null && <span className="dash-chip">{t('adminCardSuperseded')}</span>}
          {row.reversed_minor > 0 && <span className="dash-chip">-{formatMinor(row.reversed_minor, row.currency, locale)}</span>}
        </span>
      </span>
      {row.status === 'review' && (
        <p className="m-0 text-xs font-semibold text-error">{t('adminCardNeedsReview')}{row.review_reason ? `: ${reviewReasonLabel(row.review_reason, t)}` : ''}</p>
      )}
      {row.refund_state === 'unknown' && <p className="m-0 text-xs font-semibold text-error" role="alert">{t('adminCardRefundUnknown')}</p>}

      <span className="fin-chips">
        {(row.status === 'open' || row.status === 'review') && (
          <button type="button" className="dash-btn" disabled={busy} onClick={() => void reconcile()}>{t('adminCardReconcile')}</button>
        )}
        {row.status === 'review' && (
          <button type="button" className="dash-btn" aria-expanded={panel === 'resolve'} onClick={() => togglePanel('resolve')}>{t('adminCardResolve')}</button>
        )}
        {refundable && (
          <button type="button" className="dash-btn" aria-expanded={panel === 'refund'} onClick={() => togglePanel('refund')}>{t('adminCardRefund')}</button>
        )}
        {reconcilableRefundId !== null && (
          <button type="button" className="dash-btn" aria-expanded={panel === 'settle_refund'} onClick={() => togglePanel('settle_refund')}>{t('adminCardReconcile')}</button>
        )}
      </span>

      {panel === 'refund' && (
        <div className="dash fin-dialog">
          <div role="radiogroup" aria-label={t('adminCardRefund')} className="flex flex-col gap-1">
            {([['claw_back_unspent', 'adminCardClawBack'], ['keep', 'adminCardKeepCredits']] as const).map(([value, label]) => (
              <label key={value} className="inline-flex items-center gap-2 text-sm font-semibold">
                <input type="radio" name={`credits-${row.id}`} className="h-4 w-4 accent-accent" checked={credits === value} onChange={() => setCredits(value)} />
                {t(label)}
              </label>
            ))}
          </div>
          <SecurityCodeGate securityKey={SECURITY_KEY} onConfirm={refund} confirmLabel={t('adminCardRefund')} busy={busy} />
        </div>
      )}

      {panel === 'resolve' && (
        <div className="dash fin-dialog">
          <label className="dash-field">
            <span className="dash-field-label">{t('adminCardNote')}</span>
            <textarea className="dash-input" rows={2} maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <div>
            <button type="button" className="dash-btn dash-btn--ink" disabled={busy || !noteOk} onClick={() => void markHandled()}>{t('adminCardResolve')}</button>
          </div>
        </div>
      )}

      {panel === 'settle_refund' && reconcilableRefundId !== null && (
        <div className="dash fin-dialog">
          <p className="m-0 text-xs font-semibold text-error">{t('adminCardRefundUnknown')}</p>
          <div role="radiogroup" aria-label={t('adminCardReconcile')} className="flex flex-wrap gap-3">
            {(['succeeded', 'rejected'] as const).map((value) => (
              <label key={value} className="inline-flex items-center gap-2 text-sm font-semibold">
                <input type="radio" name={`outcome-${row.id}`} className="h-4 w-4 accent-accent" checked={outcome === value} onChange={() => setOutcome(value)} />
                {value}
              </label>
            ))}
          </div>
          {outcome === 'succeeded' && (
            <label className="dash-field">
              <span className="dash-field-label">{`${t('adminCardRefund')} (${row.currency.toUpperCase()})`}</span>
              <input type="text" inputMode="decimal" className="dash-input" value={amount} onChange={(event) => setAmount(event.target.value)} />
            </label>
          )}
          <label className="dash-field">
            <span className="dash-field-label">{t('adminCardNote')}</span>
            <textarea className="dash-input" rows={2} maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          {settleReady && noteOk && <SecurityCodeGate securityKey={SECURITY_KEY} onConfirm={settleRefund} confirmLabel={t('adminCardReconcile')} busy={busy} />}
        </div>
      )}
    </li>
  );
}

function PaymentsSection({ onStateChanged }: { onStateChanged: () => Promise<void> }) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const [filter, setFilter] = useState<PaymentFilter>('all');
  const [status, setStatus] = useState<CheckoutStatus | ''>('');
  const [rows, setRows] = useState<AdminPaymentRow[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // Only the newest request may fill the list: a filter changed mid-flight must not be overwritten by the old one.
  const latest = useRef(0);

  const load = useCallback(async (before?: string) => {
    const ticket = ++latest.current;
    setLoading(true);
    setFailed(false);
    try {
      const page = await listAdminPayments({ status: status === '' ? undefined : status, flag: filter === 'all' ? undefined : filter, before, limit: PAGE_SIZE });
      if (ticket !== latest.current) return;
      setRows((current) => (before === undefined ? page.items : [...current, ...page.items]));
      setNextBefore(page.next_before);
    } catch {
      if (ticket === latest.current) setFailed(true);
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [filter, status]);
  useEffect(() => { void load(); }, [load]);

  const changed = useCallback(() => Promise.all([load(), onStateChanged()]).then(() => undefined), [load, onStateChanged]);

  return (
    <DashCard title={t('adminCardPayments')} index={2}>
      <div className="flex flex-wrap items-center gap-3">
        <DashTabs label={t('adminCardPayments')} role="tablist">
          {PAYMENT_FILTERS.map((option) => (
            <button key={option} type="button" role="tab" className="dash-tab" aria-selected={filter === option} onClick={() => setFilter(option)}>
              {t(PAYMENT_FILTER_LABELS[option])}
            </button>
          ))}
        </DashTabs>
        <select className="dash-input" style={{ width: 'auto' }} aria-label={t('status')} value={status} onChange={(event) => setStatus(CHECKOUT_STATUSES.find((known) => known === event.target.value) ?? '')}>
          <option value="">{t('all')}</option>
          {CHECKOUT_STATUSES.map((known) => <option key={known} value={known}>{t(CHECKOUT_STATUS_KEYS[known])}</option>)}
        </select>
      </div>

      {failed && (
        <p className="m-0 flex flex-wrap items-center gap-3 text-xs font-semibold text-error" role="alert">
          {t('hubLoadError')}
          <button type="button" className="dash-btn" onClick={() => void load()}>{t('retry')}</button>
        </p>
      )}
      {!failed && !loading && rows.length === 0 && <p className="dash-empty">{t('adminDashNoData')}</p>}
      {rows.length > 0 && (
        <ul className="dash-rows">
          {rows.map((row) => <PaymentRow key={row.id} row={row} locale={locale} onChanged={changed} />)}
        </ul>
      )}
      {loading && <div className="dash-skeleton" style={{ height: 48 }} />}
      {nextBefore !== null && !loading && (
        <div><button type="button" className="dash-btn" onClick={() => void load(nextBefore)}>{t('seeMore')}</button></div>
      )}
    </DashCard>
  );
}

// --- Deliveries ------------------------------------------------------------------------------------

function EventsSection({ unusable }: { unusable: number }) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const [filter, setFilter] = useState<EventFilter>('failed');
  const [rows, setRows] = useState<AdminEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setFailed(false);
    try {
      const page = await listAdminEvents({ status: filter, limit: PAGE_SIZE });
      if (ticket === latest.current) setRows(page.items);
    } catch {
      if (ticket === latest.current) setFailed(true);
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [filter]);
  useEffect(() => { void load(); }, [load]);

  return (
    <DashCard title={t('adminCardEvents')} index={3}>
      <DashTabs label={t('adminCardEvents')} role="tablist">
        {EVENT_FILTERS.map((option) => (
          <button key={option} type="button" role="tab" className="dash-tab" aria-selected={filter === option} onClick={() => setFilter(option)}>{t(EVENT_STATUS_KEYS[option])}</button>
        ))}
      </DashTabs>
      <p className={cn('m-0 text-xs font-semibold', unusable > 0 ? 'text-error' : 'text-muted-foreground')}>{t('adminCardUnusable')}: {unusable}</p>
      {failed && (
        <p className="m-0 flex flex-wrap items-center gap-3 text-xs font-semibold text-error" role="alert">
          {t('hubLoadError')}
          <button type="button" className="dash-btn" onClick={() => void load()}>{t('retry')}</button>
        </p>
      )}
      {!failed && !loading && rows.length === 0 && <p className="dash-empty">{t('adminDashNoData')}</p>}
      {rows.length > 0 && (
        <ul className="dash-rows">
          {rows.map((row) => (
            <li key={row.event_id} className="dash-row dash-row--wrap">
              <span className="dash-row-main">
                <span className="dash-row-title">{row.type}</span>
                <span className="dash-row-desc break-all">{row.event_id}</span>
                {Object.entries(row.subject).map(([name, id]) => <span key={name} className="dash-row-desc break-all">{name}: {id}</span>)}
                {row.outcome_reason !== null && <span className="dash-row-desc">{reviewReasonLabel(row.outcome_reason, t)}</span>}
              </span>
              <span className="text-right">
                <span className={cn('dash-row-value block', row.status === 'failed' && 'text-error')}>{t(EVENT_STATUS_KEYS[row.status])} · {row.attempts}</span>
                <span className="dash-row-meta block">{new Date(row.received_at).toLocaleString(locale)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {loading && <div className="dash-skeleton" style={{ height: 48 }} />}
    </DashCard>
  );
}

// --- The panel ---------------------------------------------------------------------------------------

/**
 * Staff's view of card payments, in the console's Credits section. Everything it shows comes from the
 * Worker's admin routes (each checked for a platform admin inside the database); everything that moves
 * money or opens the card to members asks for the `card_payments` security code through the console's
 * one SecurityCodeGate, and turning card OFF asks for nothing because closing must always be quick.
 *
 * What needs a person is red text, never a fill: a provider that is down, a webhook that is not active,
 * an old webhook secret still set, rows waiting for review, deliveries that failed, refunds HandyPay never
 * answered and payments left unconfirmed for too long. The page reads once and again only after an action
 * of its own; nothing polls.
 */
export function AdminCardPayments() {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const [state, setState] = useState<AdminStateResponse | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await getPaymentsAdminState());
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const attention = useMemo(() => (state === null ? null : cardAttention(state)), [state]);

  return (
    <div className="dash-span-12 flex flex-col gap-4" data-testid="admin-card-payments">
      {loadFailed && (
        <p className="m-0 flex flex-wrap items-center gap-3 text-xs font-semibold text-error" role="alert">
          {t('hubLoadError')}
          <button type="button" className="dash-btn" onClick={() => void load()}>{t('retry')}</button>
        </p>
      )}
      {state === null || attention === null ? (!loadFailed && <div className="dash-skeleton" style={{ height: 170 }} />) : (
        <>
          <DashCard title={t('adminCardHealth')} index={0} action={<CreditCard size={16} className="dash-muted-text" aria-hidden="true" />}>
            {providerProblems(state.provider, t).map((problem) => (
              <p key={problem} className="m-0 text-xs font-semibold text-error" role="alert">{problem}</p>
            ))}
            {!attention.providerDown && !attention.webhookInactive && !attention.previousSecretSet && (
              <p className="m-0 text-xs font-semibold text-muted-foreground">
                {state.provider.status === 'ok' ? t('adminCardHealthOk') : `${t('adminCardHealth')}: ${t(PROVIDER_STATUS_KEYS[state.provider.status])}`}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Stat label={t('adminCardNeedsReview')} value={attention.review} red={attention.review > 0} />
              <Stat label={`${t('adminCardEvents')} · ${t(EVENT_STATUS_KEYS.failed)}`} value={attention.failedEvents} red={attention.failedEvents > 0} />
              <Stat label={`${t('adminCardEvents')} · ${t(EVENT_STATUS_KEYS.unmatched)}`} value={state.counts.unmatched_events} />
              <Stat label={t('adminCardUnusable')} value={attention.unusableDeliveries} red={attention.unusableDeliveries > 0} />
              <Stat label={t('adminCardUnknownRefunds')} value={attention.unknownRefunds} red={attention.unknownRefunds > 0} />
              <Stat label={t('adminCardFailedTasks')} value={attention.failedTasks} red={attention.failedTasks > 0} />
              <Stat label={t('adminCardPendingTasks')} value={state.counts.pending_tasks} />
              <Stat label={t('adminCardLastCheck')} value={formatLastCheck(state.provider.checked_at, locale)} red={attention.healthStale} />
              <Stat
                label={t('adminCardOldestPaid')}
                value={state.ages.oldest_paid_unconfirmed_minutes === null ? '-' : formatAge(state.ages.oldest_paid_unconfirmed_minutes, locale)}
                red={attention.paidUnconfirmedLate}
              />
              <Stat
                label={t('adminCardOldestReview')}
                value={state.ages.oldest_review_minutes === null ? '-' : formatAge(state.ages.oldest_review_minutes, locale)}
                red={attention.reviewLate}
              />
            </div>
          </DashCard>

          <SwitchSection state={state} onSaved={load} />
          <PaymentsSection onStateChanged={load} />
          <EventsSection unusable={attention.unusableDeliveries} />

          {state.shapes.length > 0 && (
            <DashCard title={t('adminCardShapes')} index={4}>
              {state.shapes.map((entry) => (
                <details key={entry.type}>
                  <summary className="text-sm font-semibold">{entry.type}</summary>
                  <pre className="m-0 mt-2 overflow-x-auto text-xs">{entry.shape.join('\n')}</pre>
                </details>
              ))}
            </DashCard>
          )}
        </>
      )}
    </div>
  );
}
