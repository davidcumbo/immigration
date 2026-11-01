import {
  CHECKOUT_STATUSES,
  isPaymentPurpose,
  type AdminEventRow,
  type AdminEventsResponse,
  type AdminItemRow,
  type AdminItemsRequest,
  type AdminPaymentRow,
  type AdminPaymentsResponse,
  type AdminRecheckRequest,
  type AdminRecheckResponse,
  type AdminRefundRefusal,
  type AdminRefundRequest,
  type AdminRefundResolveRequest,
  type AdminRefundResult,
  type AdminResolveRequest,
  type AdminStateResponse,
  type AdminSwitchRequest,
  type AdminWriteResult,
  type CardMode,
  type CheckoutStatus,
  type SwitchRefusal,
} from './paymentContract';
import { callPayments, isRecord, parseCheckoutView } from './paymentsClient';

/**
 * The staff side of the card payment routes (CONSOLE ONLY: it is listed in scripts/console-isolation.mjs,
 * so the public bundle never carries it). The routes live on the public host like every other /api/*
 * route; what protects the money-moving ones is the `card_payments` security code the caller types,
 * checked in the database, and the staff check inside SQL for the rest. Nothing here is a control.
 *
 * A wrong, missing or locked security code is HTTP 200 with `ok: false`: it is data the panel shows
 * next to the field, not an exception. Every other failure is a `PaymentRequestError`.
 */

const ADMIN_TIMEOUT_MS = 30_000;

const CARD_MODES: readonly CardMode[] = ['off', 'admin', 'on'];
const PROVIDER_STATUSES: readonly AdminStateResponse['provider']['status'][] = ['unknown', 'ok', 'degraded', 'down'];
const SWITCH_REFUSALS: readonly SwitchRefusal[] = ['no_code', 'invalid_code', 'locked'];
const REFUND_REFUSALS: readonly AdminRefundRefusal[] = [...SWITCH_REFUSALS, 'not_found', 'not_refundable', 'refund_in_progress', 'nothing_refundable', 'invalid_amount'];
const REFUND_STATES: readonly Extract<AdminRefundResult, { ok: true }>['state'][] = ['done', 'unknown', 'rejected'];
const EVENT_STATUSES: readonly AdminEventRow['status'][] = ['received', 'processing', 'done', 'deferred', 'unmatched', 'ignored', 'failed'];
const REFUND_STATE_MARKS: readonly (AdminPaymentRow['refund_state'])[] = [null, 'pending', 'unknown'];

type Primitive = 'string' | 'number' | 'boolean';

/** Present with the right type, or null where null is allowed. */
function isTypedOrNull(value: unknown, type: Primitive): boolean {
  return value === null || typeof value === type;
}

function allTyped(record: Record<string, unknown>, type: Primitive, keys: readonly string[]): boolean {
  return keys.every((key) => typeof record[key] === type);
}

function allTypedOrNull(record: Record<string, unknown>, type: Primitive, keys: readonly string[]): boolean {
  return keys.every((key) => isTypedOrNull(record[key], type));
}

// Each guard checks what the panel switches on (discriminators, the numbers it adds up, the arrays it
// walks, the nullable text it prints) so a body that is not the contract is a failure, not a blank screen.

function isAdminItemRow(value: unknown): value is AdminItemRow {
  return isRecord(value)
    && (value.purpose === 'credit_pack' || value.purpose === 'ai_plan')
    && allTyped(value, 'string', ['item_id', 'name', 'currency'])
    && allTyped(value, 'boolean', ['enabled', 'eligible'])
    && allTypedOrNull(value, 'number', ['amount_minor'])
    && allTypedOrNull(value, 'string', ['reason']);
}

function isAdminState(value: unknown): value is AdminStateResponse {
  if (!isRecord(value)) return false;
  const { settings, provider, counts, ages, items, shapes } = value;
  return isRecord(settings)
    && CARD_MODES.some((mode) => mode === settings.card_mode)
    && Array.isArray(settings.card_purposes) && settings.card_purposes.every(isPaymentPurpose)
    && Array.isArray(settings.card_currencies) && settings.card_currencies.every((currency) => typeof currency === 'string')
    && allTyped(settings, 'number', ['min_account_age_hours'])
    && allTyped(settings, 'string', ['updated_at'])
    && isRecord(provider)
    && PROVIDER_STATUSES.some((status) => status === provider.status)
    && allTypedOrNull(provider, 'string', ['code', 'checked_at', 'degraded_until', 'previous_secret_since'])
    && allTypedOrNull(provider, 'boolean', ['webhook_active'])
    && allTypedOrNull(provider, 'number', ['webhook_consecutive_failures'])
    && isRecord(counts)
    && allTyped(counts, 'number', ['open', 'review', 'failed_events', 'unmatched_events', 'unusable_deliveries_24h', 'pending_tasks', 'failed_tasks', 'unknown_refunds'])
    && isRecord(ages)
    && allTypedOrNull(ages, 'number', ['oldest_paid_unconfirmed_minutes', 'oldest_review_minutes'])
    && Array.isArray(items) && items.every(isAdminItemRow)
    && Array.isArray(shapes) && shapes.every((entry) => isRecord(entry) && typeof entry.type === 'string' && Array.isArray(entry.shape) && entry.shape.every((path) => typeof path === 'string'));
}

function isAdminPaymentRow(value: unknown): value is AdminPaymentRow {
  return isRecord(value)
    && isPaymentPurpose(value.purpose)
    && CHECKOUT_STATUSES.some((status) => status === value.status)
    && REFUND_STATE_MARKS.some((mark) => mark === value.refund_state)
    && allTyped(value, 'string', ['id', 'currency', 'created_at'])
    && allTyped(value, 'number', ['amount_minor', 'reversed_minor'])
    && allTyped(value, 'boolean', ['livemode'])
    && allTypedOrNull(value, 'string', ['user_id', 'display_name', 'summary', 'review_reason', 'failure_code', 'last_provider_status', 'last_provider_payment_status', 'refund_id', 'superseded_request_id', 'completed_at'])
    && allTypedOrNull(value, 'boolean', ['has_verified_claim']);
}

function isAdminEventRow(value: unknown): value is AdminEventRow {
  return isRecord(value)
    && EVENT_STATUSES.some((status) => status === value.status)
    && allTyped(value, 'string', ['event_id', 'type', 'received_at'])
    && allTyped(value, 'number', ['attempts'])
    && allTypedOrNull(value, 'string', ['outcome_reason'])
    && isRecord(value.subject) && Object.values(value.subject).every((id) => typeof id === 'string');
}

function parseState(body: unknown): AdminStateResponse | null {
  return isAdminState(body) ? body : null;
}

function parsePayments(body: unknown): AdminPaymentsResponse | null {
  if (!isRecord(body) || !Array.isArray(body.items) || !body.items.every(isAdminPaymentRow)) return null;
  const nextBefore = typeof body.next_before === 'string' ? body.next_before : body.next_before === null ? null : undefined;
  return nextBefore === undefined ? null : { items: body.items, next_before: nextBefore };
}

function parseEvents(body: unknown): AdminEventsResponse | null {
  return isRecord(body) && Array.isArray(body.items) && body.items.every(isAdminEventRow) ? { items: body.items } : null;
}

function parseWriteResult(body: unknown): AdminWriteResult | null {
  if (!isRecord(body)) return null;
  if (body.ok === true) return { ok: true };
  const reason = SWITCH_REFUSALS.find((known) => known === body.reason);
  return body.ok === false && reason !== undefined ? { ok: false, reason } : null;
}

function parseRefund(body: unknown): AdminRefundResult | null {
  if (!isRecord(body)) return null;
  if (body.ok === true) {
    const state = REFUND_STATES.find((known) => known === body.state);
    return typeof body.refund_id === 'string' && state !== undefined && typeof body.reversed_minor === 'number' && Number.isFinite(body.reversed_minor)
      ? { ok: true, refund_id: body.refund_id, state, reversed_minor: body.reversed_minor }
      : null;
  }
  const reason = REFUND_REFUSALS.find((known) => known === body.reason);
  return body.ok === false && reason !== undefined ? { ok: false, reason } : null;
}

/** The refusal of a manual resolution is a sentence-free token like the others; the panel shows it as it is. */
function parseRefundResolution(body: unknown): { ok: true } | { ok: false; reason: string } | null {
  if (!isRecord(body)) return null;
  if (body.ok === true) return { ok: true };
  return body.ok === false && typeof body.reason === 'string' && body.reason !== '' ? { ok: false, reason: body.reason } : null;
}

function parseOk(body: unknown): { ok: true } | null {
  return isRecord(body) && body.ok === true ? { ok: true } : null;
}

function parseRecheck(body: unknown): AdminRecheckResponse | null {
  if (!isRecord(body) || body.ok !== true) return null;
  const checkout = parseCheckoutView(body.checkout);
  return checkout === null ? null : { ok: true, checkout };
}

/** `?a=1&b=2` from the values that were given, or nothing at all. */
function queryString(values: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) query.set(key, String(value));
  }
  const text = query.toString();
  return text === '' ? '' : `?${text}`;
}

// --- The calls ------------------------------------------------------------------------------

export function getPaymentsAdminState(): Promise<AdminStateResponse> {
  return callPayments({ method: 'GET', path: '/api/billing/admin/state', timeoutMs: ADMIN_TIMEOUT_MS, parse: parseState });
}

export function listAdminPayments(query: { status?: CheckoutStatus; flag?: 'review' | 'superseded' | 'unknown_refund'; before?: string; limit?: number }): Promise<AdminPaymentsResponse> {
  return callPayments({
    method: 'GET',
    path: `/api/billing/admin/payments${queryString({ status: query.status, flag: query.flag, before: query.before, limit: query.limit })}`,
    timeoutMs: ADMIN_TIMEOUT_MS,
    parse: parsePayments,
  });
}

export function listAdminEvents(query: { status?: 'unmatched' | 'failed' | 'ignored'; limit?: number }): Promise<AdminEventsResponse> {
  return callPayments({
    method: 'GET',
    path: `/api/billing/admin/events${queryString({ status: query.status, limit: query.limit })}`,
    timeoutMs: ADMIN_TIMEOUT_MS,
    parse: parseEvents,
  });
}

/** The master switch. Needs the `card_payments` security code; a refused code comes back as `{ ok: false, reason }`. */
export function setCardSwitch(body: AdminSwitchRequest): Promise<AdminWriteResult> {
  return callPayments({ method: 'POST', path: '/api/billing/admin/switch', body, timeoutMs: ADMIN_TIMEOUT_MS, parse: parseWriteResult });
}

/** Turns card on or off for a list of packs or plans. */
export function setCardItems(body: AdminItemsRequest): Promise<AdminWriteResult> {
  return callPayments({ method: 'POST', path: '/api/billing/admin/items', body, timeoutMs: ADMIN_TIMEOUT_MS, parse: parseWriteResult });
}

export function refundPayment(body: AdminRefundRequest): Promise<AdminRefundResult> {
  return callPayments({ method: 'POST', path: '/api/billing/admin/refund', body, timeoutMs: ADMIN_TIMEOUT_MS, parse: parseRefund });
}

/** Settles a refund whose outcome HandyPay never confirmed, from what staff read on its dashboard. */
export function resolveRefund(body: AdminRefundResolveRequest): Promise<{ ok: true } | { ok: false; reason: string }> {
  return callPayments({ method: 'POST', path: '/api/billing/admin/refund/resolve', body, timeoutMs: ADMIN_TIMEOUT_MS, parse: parseRefundResolution });
}

/** Closes a payment that was in review, with the note staff wrote. */
export function resolvePayment(body: AdminResolveRequest): Promise<{ ok: true }> {
  return callPayments({ method: 'POST', path: '/api/billing/admin/resolve', body, timeoutMs: ADMIN_TIMEOUT_MS, parse: parseOk });
}

/** Asks HandyPay once about an open checkout and applies the answer. */
export function recheckPayment(body: AdminRecheckRequest): Promise<AdminRecheckResponse> {
  return callPayments({ method: 'POST', path: '/api/billing/admin/recheck', body, timeoutMs: ADMIN_TIMEOUT_MS, parse: parseRecheck });
}
