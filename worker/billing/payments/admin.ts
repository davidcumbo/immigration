/**
 * The staff side of the card payments (worker/billing/payments/): what the console's card panel calls.
 *
 * The CALLER (api.ts) has authenticated the staff member (the token is proven, a session the Auth service
 * confirms), applied the per-staff limiter and read the bounded JSON body. What is decided here:
 *
 *   - WHO IS STAFF IS THE DATABASE'S ANSWER. Every staff function checks the role inside SQL, so the call is
 *     made WITH THE STAFF MEMBER'S OWN TOKEN (`memberRpc`) and a refusal (42501) is `forbidden`. This file has
 *     no role check of its own that a bug here could turn off.
 *   - THE SECURITY CODE IS THE DATABASE'S TOO. The switch, enabling items, a refund and the reconciliation of an
 *     unanswered refund carry the code `card_payments`; the database counts failures and locks. A refused code
 *     RETURNS `{ok: false, reason}` (HTTP 200, the failure is data) so the attempt row persists. The code is
 *     passed through and never logged, stored or echoed here.
 *   - NOTHING REACHES HANDYPAY UNLESS THE DATABASE SAID YES FIRST. A refund is reserved in the database before
 *     any request exists (`payment_admin_begin_refund` validates, checks the code and reserves the amount), the
 *     amount sent is the one the reservation says, and the outcome is written back with the service key
 *     (`payment_finish_refund`). A refund whose answer was lost is `unknown`: it BLOCKS further refunds of that
 *     payment until staff reconcile it against the HandyPay dashboard, because there is no refund GET.
 *   - TEXT FROM STAFF IS TEXT: notes are validated (length, no control characters), never repaired.
 *
 * Every request body is read field by field; whatever else it carries is never forwarded.
 */

import {
  CHECKOUT_STATUSES,
  isPaymentPurpose,
  PAYMENT_PURPOSES,
  toCheckoutState,
  type AdminItemsRequest,
  type AdminRecheckRequest,
  type AdminRecheckResponse,
  type AdminRefundRequest,
  type AdminRefundRefusal,
  type AdminRefundResult,
  type AdminRefundResolveRequest,
  type AdminResolveRequest,
  type AdminSwitchRequest,
  type CardMode,
  type CheckoutStatus,
  type CheckoutView,
  type CreditsAction,
  type PaymentErrorCode,
  type PaymentPurpose,
} from '../../../src/lib/paymentContract';
import { codePointLength, normalizeUserText, TEXT_LIMITS } from '../../../src/lib/textSecurity';
import { resolveHandyPayConfig } from '../handypay/config';
import { HandyPayError } from '../handypay/errors';
import { isCheckoutSessionId, isRefundId } from '../handypay/ids';
import type { RefundReason } from '../handypay/requests';
import { isCurrencyCode, isMachineToken, isRecord, own } from '../handypay/untrusted';
import type { CheckoutPrincipal } from './checkout';
import type { PaymentsDeps, PaymentsEnv } from './env';
import { applySessionFromProvider, handyPayClientFor, isUuid, noteProviderFailure, PROVIDER_READ_TIMEOUT_MS } from './process';
import { memberRpc, PaymentRpcError, paymentsServiceRpc } from './service';

/** What a staff route answers: the value for a 200, or the error body's code and status. */
export type AdminOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: PaymentErrorCode; readonly status: number };

const refusal = (code: PaymentErrorCode, status: number): { readonly ok: false; readonly code: PaymentErrorCode; readonly status: number } => ({ ok: false, code, status });

// ---------------------------------------------------------------------------------------------
// Limits of what a staff request may say
// ---------------------------------------------------------------------------------------------

const CARD_MODES: readonly CardMode[] = ['off', 'admin', 'on'];
const CREDITS_ACTIONS: readonly CreditsAction[] = ['claw_back_unspent', 'keep'];
const REFUND_REASONS: readonly RefundReason[] = ['duplicate', 'fraudulent', 'requested_by_customer'];
const REVIEW_FLAGS = ['review', 'superseded', 'unknown_refund'] as const;
const EVENT_STATUSES = ['unmatched', 'failed', 'ignored'] as const;
/** The same ceilings the lists apply: a page of staff rows, at most this many. */
const ADMIN_LIST_DEFAULT_LIMIT = 50;
const ADMIN_LIST_MAX_LIMIT = 100;
/** The security code is a short secret typed by a person; anything longer is not one. */
const MAX_CODE_LENGTH = 128;
/** Items enabled or disabled in one call: a catalogue page, not a bulk import. */
const MAX_ITEMS_PER_CALL = 100;
/** `min_account_age_hours`: the database's own ceiling (30 days, payment_settings, D44): a larger value would only come back as a refusal of the database. */
export const MAX_ACCOUNT_AGE_HOURS = 720;
const NOTE_MIN_CHARS = 5;
const NOTE_MAX_CHARS = TEXT_LIMITS.short;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function oneOf<T extends string>(allowed: readonly T[], value: unknown): T | null {
  return allowed.find((candidate) => candidate === value) ?? null;
}

function boundedInteger(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : null;
}

/** An optional field: `undefined` and `null` both mean "not sent". */
const sent = (value: unknown): boolean => value !== undefined && value !== null;

/** The code, when sent: a non-empty string within the cap. A wrong type is a malformed request, not "no code". */
function codeOf(body: Readonly<Record<string, unknown>>): { readonly valid: boolean; readonly code: string | null } {
  const code = own(body, 'code');
  if (!sent(code)) return { valid: true, code: null };
  return typeof code === 'string' && code.length >= 1 && code.length <= MAX_CODE_LENGTH ? { valid: true, code } : { valid: false, code: null };
}

/** A staff note: validated, never repaired. Control characters and over-long text are refusals, not trimmed. */
function noteOf(value: unknown): string | null {
  if (typeof value !== 'string' || normalizeUserText(value, NOTE_MAX_CHARS) !== value) return null;
  const note = value.trim();
  const length = codePointLength(note);
  return length >= NOTE_MIN_CHARS && length <= NOTE_MAX_CHARS ? note : null;
}

// ---------------------------------------------------------------------------------------------
// Request guards
// ---------------------------------------------------------------------------------------------

export function parseSwitchRequest(body: unknown): AdminSwitchRequest | null {
  if (!isRecord(body)) return null;
  const mode = oneOf(CARD_MODES, own(body, 'mode'));
  const rawPurposes = own(body, 'purposes');
  const rawAge = own(body, 'min_account_age_hours');
  const code = codeOf(body);
  if (mode === null || !code.valid) return null;
  const request: AdminSwitchRequest = { mode };
  if (sent(rawPurposes)) {
    if (!Array.isArray(rawPurposes) || rawPurposes.length > PAYMENT_PURPOSES.length) return null;
    const purposes: PaymentPurpose[] = [];
    for (const purpose of rawPurposes) {
      if (!isPaymentPurpose(purpose) || purposes.includes(purpose)) return null;
      purposes.push(purpose);
    }
    request.purposes = purposes;
  }
  if (sent(rawAge)) {
    const age = boundedInteger(rawAge, 0, MAX_ACCOUNT_AGE_HOURS);
    if (age === null) return null;
    request.min_account_age_hours = age;
  }
  if (code.code !== null) request.code = code.code;
  return request;
}

export function parseItemsRequest(body: unknown): AdminItemsRequest | null {
  if (!isRecord(body)) return null;
  const purpose = oneOf(['credit_pack', 'ai_plan'] as const, own(body, 'purpose'));
  const ids = own(body, 'item_ids');
  const enabled = own(body, 'enabled');
  const code = codeOf(body);
  if (purpose === null || typeof enabled !== 'boolean' || !code.valid) return null;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_ITEMS_PER_CALL) return null;
  const itemIds: string[] = [];
  for (const id of ids) {
    if (!isUuid(id)) return null;
    itemIds.push(id);
  }
  return { purpose, item_ids: itemIds, enabled, ...(code.code === null ? {} : { code: code.code }) };
}

export function parseRefundRequest(body: unknown): AdminRefundRequest | null {
  if (!isRecord(body)) return null;
  const checkoutId = own(body, 'checkout_id');
  const rawAmount = own(body, 'amount_minor');
  const rawReason = own(body, 'reason');
  const rawAction = own(body, 'credits_action');
  const code = codeOf(body);
  if (!isUuid(checkoutId) || !code.valid || code.code === null) return null;
  const request: AdminRefundRequest = { checkout_id: checkoutId, code: code.code };
  if (sent(rawAmount)) {
    const amount = boundedInteger(rawAmount, 1, Number.MAX_SAFE_INTEGER);
    if (amount === null) return null;
    request.amount_minor = amount;
  }
  if (sent(rawReason)) {
    const reason = oneOf(REFUND_REASONS, rawReason);
    if (reason === null) return null;
    request.reason = reason;
  }
  if (sent(rawAction)) {
    const action = oneOf(CREDITS_ACTIONS, rawAction);
    if (action === null) return null;
    request.credits_action = action;
  }
  return request;
}

export function parseResolveRefundRequest(body: unknown): AdminRefundResolveRequest | null {
  if (!isRecord(body)) return null;
  const refundId = own(body, 'refund_id');
  const outcome = oneOf(['succeeded', 'rejected'] as const, own(body, 'outcome'));
  const rawAmount = own(body, 'amount_minor');
  const note = noteOf(own(body, 'note'));
  const code = codeOf(body);
  if (!isUuid(refundId) || outcome === null || note === null || !code.valid || code.code === null) return null;
  const request: AdminRefundResolveRequest = { refund_id: refundId, outcome, note, code: code.code };
  if (sent(rawAmount)) {
    const amount = boundedInteger(rawAmount, 1, Number.MAX_SAFE_INTEGER);
    if (amount === null) return null;
    request.amount_minor = amount;
  }
  return request;
}

export function parseResolveRequest(body: unknown): AdminResolveRequest | null {
  if (!isRecord(body)) return null;
  const checkoutId = own(body, 'checkout_id');
  const note = noteOf(own(body, 'note'));
  return isUuid(checkoutId) && note !== null ? { checkout_id: checkoutId, note } : null;
}

export function parseRecheckRequest(body: unknown): AdminRecheckRequest | null {
  if (!isRecord(body)) return null;
  const checkoutId = own(body, 'checkout_id');
  return isUuid(checkoutId) ? { checkout_id: checkoutId } : null;
}

export interface PaymentsQuery {
  readonly status: CheckoutStatus | null;
  readonly flag: (typeof REVIEW_FLAGS)[number] | null;
  readonly before: string | null;
  readonly limit: number;
}

export interface EventsQuery {
  readonly status: (typeof EVENT_STATUSES)[number] | null;
  readonly limit: number;
}

/** `?limit=` as a bounded integer, the default when absent; null when present and not one. */
function limitOf(params: URLSearchParams): number | null {
  const raw = params.get('limit');
  if (raw === null) return ADMIN_LIST_DEFAULT_LIMIT;
  return /^\d{1,3}$/.test(raw) ? boundedInteger(Number(raw), 1, ADMIN_LIST_MAX_LIMIT) : null;
}

export function parsePaymentsQuery(params: URLSearchParams): PaymentsQuery | null {
  const status = params.get('status');
  const flag = params.get('flag');
  const before = params.get('before');
  const limit = limitOf(params);
  const parsedStatus = status === null ? null : oneOf(CHECKOUT_STATUSES, status);
  const parsedFlag = flag === null ? null : oneOf(REVIEW_FLAGS, flag);
  if (limit === null || (status !== null && parsedStatus === null) || (flag !== null && parsedFlag === null)) return null;
  if (before !== null && !(ISO_INSTANT.test(before) && Number.isFinite(Date.parse(before)))) return null;
  return { status: parsedStatus, flag: parsedFlag, before, limit };
}

export function parseEventsQuery(params: URLSearchParams): EventsQuery | null {
  const status = params.get('status');
  const parsedStatus = status === null ? null : oneOf(EVENT_STATUSES, status);
  const limit = limitOf(params);
  return limit === null || (status !== null && parsedStatus === null) ? null : { status: parsedStatus, limit };
}

// ---------------------------------------------------------------------------------------------
// The staff member's own calls
// ---------------------------------------------------------------------------------------------

/** A database signal on a staff route as the answer of the route (the table of Appendix 12.6; a rejected 42501 here is "not staff", the token was proven before). */
function refusalOfRpc(error: PaymentRpcError): ReturnType<typeof refusal> {
  switch (error.kind) {
    case 'unauthorized':
      return refusal('forbidden', 403);
    case 'not_found':
      return refusal('not_found', 404);
    case 'refused':
      return refusal('invalid_request', 400);
    case 'unavailable':
      return refusal('provider_unavailable', 503);
  }
}

/** A staff function called AS the staff member: the database decides who they are. */
async function asStaff(env: PaymentsEnv, principal: CheckoutPrincipal, fn: string, args: Readonly<Record<string, unknown>>): Promise<AdminOutcome<unknown>> {
  try {
    return { ok: true, value: await memberRpc(env, principal.accessToken, fn, args) };
  } catch (error) {
    if (error instanceof PaymentRpcError) return refusalOfRpc(error);
    throw error;
  }
}

/** What a staff read forwards: the database's own object, for the part of it the console relies on. */
export type Forwarded = Readonly<Record<string, unknown>>;

/** An answer that is a plain object with the expected parts is forwarded as the database made it (staff-only data from our own function); anything else is not an answer. */
async function forwarded(call: Promise<AdminOutcome<unknown>>, shapeOk: (answer: Record<string, unknown>) => boolean): Promise<AdminOutcome<Forwarded>> {
  const outcome = await call;
  if (!outcome.ok) return outcome;
  const answer = outcome.value;
  return isRecord(answer) && shapeOk(answer) ? { ok: true, value: answer } : refusal('provider_unavailable', 503);
}

export function adminState(env: PaymentsEnv, principal: CheckoutPrincipal): Promise<AdminOutcome<Forwarded>> {
  return forwarded(asStaff(env, principal, 'payment_admin_state', {}), (answer) => isRecord(answer.settings) && isRecord(answer.provider) && Array.isArray(answer.items));
}

export function adminPayments(env: PaymentsEnv, principal: CheckoutPrincipal, query: PaymentsQuery): Promise<AdminOutcome<Forwarded>> {
  return forwarded(
    asStaff(env, principal, 'payment_admin_list', { p_status: query.status, p_flag: query.flag, p_limit: query.limit, p_before: query.before }),
    (answer) => Array.isArray(answer.items),
  );
}

export function adminEvents(env: PaymentsEnv, principal: CheckoutPrincipal, query: EventsQuery): Promise<AdminOutcome<Forwarded>> {
  return forwarded(asStaff(env, principal, 'payment_admin_list_events', { p_status: query.status, p_limit: query.limit }), (answer) => Array.isArray(answer.items));
}

// ---------------------------------------------------------------------------------------------
// Writes that are data, not errors: ok, or a named refusal
// ---------------------------------------------------------------------------------------------

type Refusals = readonly string[];

/** The shape of the contract's AdminWriteResult, with the reason as a closed list allowed it. */
export type WriteReply = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/** The code failures that every code-protected function can answer with. */
const CODE_REFUSALS = ['no_code', 'invalid_code', 'locked'] as const;

/**
 * `{ok: true}` or `{ok: false, reason}` with a reason from the closed list. A reason this Worker does not know is
 * not passed on (a console must never be handed free text from a function), and neither is an answer of any
 * other shape: both are a failure of the route.
 */
function writeResultOf(answer: unknown, reasons: Refusals): WriteReply | null {
  if (!isRecord(answer)) return null;
  if (answer.ok === true) return { ok: true };
  const reason = answer.reason;
  return answer.ok === false && typeof reason === 'string' && reasons.includes(reason) ? { ok: false, reason } : null;
}

async function write(call: Promise<AdminOutcome<unknown>>, reasons: Refusals): Promise<AdminOutcome<WriteReply>> {
  const outcome = await call;
  if (!outcome.ok) return outcome;
  const result = writeResultOf(outcome.value, reasons);
  return result === null ? refusal('provider_unavailable', 503) : { ok: true, value: result };
}

export function adminSwitch(env: PaymentsEnv, principal: CheckoutPrincipal, request: AdminSwitchRequest): Promise<AdminOutcome<WriteReply>> {
  return write(
    asStaff(env, principal, 'payment_admin_set_card', {
      p_mode: request.mode,
      p_purposes: request.purposes ?? null,
      p_code: request.code ?? null,
      p_min_account_age_hours: request.min_account_age_hours ?? null,
    }),
    CODE_REFUSALS,
  );
}

export function adminItems(env: PaymentsEnv, principal: CheckoutPrincipal, request: AdminItemsRequest): Promise<AdminOutcome<WriteReply>> {
  return write(
    asStaff(env, principal, 'payment_admin_set_card_items', { p_purpose: request.purpose, p_item_ids: request.item_ids, p_enabled: request.enabled, p_code: request.code ?? null }),
    CODE_REFUSALS,
  );
}

export function adminResolve(env: PaymentsEnv, principal: CheckoutPrincipal, request: AdminResolveRequest): Promise<AdminOutcome<WriteReply>> {
  return write(asStaff(env, principal, 'payment_admin_resolve', { p_checkout_id: request.checkout_id, p_note: request.note }), ['not_found', 'not_flagged']);
}

export function adminResolveRefund(env: PaymentsEnv, principal: CheckoutPrincipal, request: AdminRefundResolveRequest): Promise<AdminOutcome<WriteReply>> {
  return write(
    asStaff(env, principal, 'payment_admin_resolve_refund', {
      p_refund_id: request.refund_id,
      p_outcome: request.outcome,
      p_amount_minor: request.amount_minor ?? null,
      p_note: request.note,
      p_code: request.code,
    }),
    [...CODE_REFUSALS, 'unknown_refund', 'not_unknown', 'invalid_amount'],
  );
}

// ---------------------------------------------------------------------------------------------
// A refund: reserve in the database, tell HandyPay, write the outcome back
// ---------------------------------------------------------------------------------------------

const REFUND_REFUSALS: readonly AdminRefundRefusal[] = [
  'no_code', 'invalid_code', 'locked', 'not_found', 'not_refundable', 'refund_in_progress', 'nothing_refundable', 'invalid_amount',
];
const SETTLED_STATES = ['succeeded', 'rejected', 'unknown'] as const;
/** The database settles a refund once; a lost answer is retried this many times in all before it is reported. */
export const FINISH_ATTEMPTS = 2;

interface Reservation {
  readonly refundId: string;
  readonly sessionId: string;
  readonly livemode: boolean;
  readonly amountMinor: number;
}

function reservationOf(answer: Record<string, unknown>): Reservation | null {
  const refundId = answer.refund_id;
  const sessionId = answer.provider_session_id;
  const amount = answer.refund_minor;
  if (!isUuid(refundId) || !isCheckoutSessionId(sessionId) || typeof answer.livemode !== 'boolean') return null;
  const amountMinor = boundedInteger(amount, 1, Number.MAX_SAFE_INTEGER);
  return amountMinor === null ? null : { refundId, sessionId, livemode: answer.livemode, amountMinor };
}

type Sent =
  | { readonly outcome: 'succeeded'; readonly providerRef: string | null }
  | { readonly outcome: 'rejected' | 'unknown'; readonly providerRef: null };

/**
 * What a HandyPay failure means for the reservation. HandyPay did NOT act on a request it refused or never
 * received: the reservation is released (`rejected`). It MAY have acted on one whose answer was lost, was a
 * server error or an unreadable one, or which says the payment is already refunded: that stays `unknown` and
 * blocks a second refund until staff look at the dashboard.
 */
function verdictOfRefundFailure(error: HandyPayError): 'rejected' | 'unknown' {
  switch (error.kind) {
    case 'unavailable':
    case 'timeout':
    case 'invalid_response':
    case 'conflict':
      return 'unknown';
    case 'rejected':
      return error.code === 'already_refunded' ? 'unknown' : 'rejected';
    default:
      // rate_limited, unauthorized, not_found and budget_exhausted: the refund was not made.
      return 'rejected';
  }
}

async function sendRefund(env: PaymentsEnv, deps: PaymentsDeps, reservation: Reservation, reason: RefundReason | undefined): Promise<Sent> {
  const config = resolveHandyPayConfig(env);
  // No key, or a key of the other mode: HandyPay cannot see this payment, nothing is sent and the reservation is released.
  if (config === null || (config.mode === 'live') !== reservation.livemode) return { outcome: 'rejected', providerRef: null };
  try {
    const refund = await handyPayClientFor(config, deps, 'manage', PROVIDER_READ_TIMEOUT_MS).createRefund({
      sessionId: reservation.sessionId,
      amount: reservation.amountMinor,
      ...(reason === undefined ? {} : { reason }),
    });
    // The amount sent is always explicit, so the amount refunded must be it; anything else is checked against the dashboard.
    if (refund.amount !== reservation.amountMinor) return { outcome: 'unknown', providerRef: null };
    return { outcome: 'succeeded', providerRef: isRefundId(refund.id) ? refund.id : null };
  } catch (error) {
    if (!(error instanceof HandyPayError)) throw error;
    await noteProviderFailure(env, deps, error);
    console.error(JSON.stringify({ msg: 'payment_refund_failed', code: error.code ?? error.kind, status: error.status, request_id: error.requestId }));
    return { outcome: verdictOfRefundFailure(error), providerRef: null };
  }
}

interface Settled {
  readonly state: (typeof SETTLED_STATES)[number];
  readonly reversedMinor: number;
}

/** Writes the outcome on the reservation. Null when the database would not take it after the retries. */
async function finishRefund(env: PaymentsEnv, refundId: string, sentRefund: Sent): Promise<Settled | null> {
  for (let attempt = 0; attempt < FINISH_ATTEMPTS; attempt += 1) {
    let answer: unknown;
    try {
      answer = await paymentsServiceRpc(env, 'payment_finish_refund', { p_refund_id: refundId, p_outcome: sentRefund.outcome, p_provider_ref: sentRefund.providerRef });
    } catch (error) {
      if (!(error instanceof PaymentRpcError)) throw error;
      continue;
    }
    if (!isRecord(answer) || answer.ok !== true) return null;
    const state = oneOf(SETTLED_STATES, answer.state);
    const reversedMinor = boundedInteger(answer.reversed_minor, 0, Number.MAX_SAFE_INTEGER);
    return state === null || reversedMinor === null ? null : { state, reversedMinor };
  }
  return null;
}

export async function adminRefund(env: PaymentsEnv, deps: PaymentsDeps, principal: CheckoutPrincipal, request: AdminRefundRequest): Promise<AdminOutcome<AdminRefundResult>> {
  // 1. The database validates, checks the security code and reserves the amount. Nothing below happens without its yes.
  const reserved = await asStaff(env, principal, 'payment_admin_begin_refund', {
    p_checkout_id: request.checkout_id,
    p_amount_minor: request.amount_minor ?? null,
    p_credits_action: request.credits_action ?? 'claw_back_unspent',
    p_reason: request.reason ?? null,
    p_code: request.code,
  });
  if (!reserved.ok) return reserved;
  const answer = reserved.value;
  if (!isRecord(answer)) return refusal('provider_unavailable', 503);
  if (answer.ok === false) {
    const reason = oneOf(REFUND_REFUSALS, answer.reason);
    return reason === null ? refusal('provider_unavailable', 503) : { ok: true, value: { ok: false, reason } };
  }
  const reservation = answer.ok === true ? reservationOf(answer) : null;
  if (reservation === null) {
    // A "yes" we cannot read may have reserved an amount: staff are told, and the reservation shows in their list.
    console.error(JSON.stringify({ msg: 'payment_alert', code: 'refund_unknown' }));
    return refusal('provider_unavailable', 503);
  }

  // 2. HandyPay is told (the manage lane), with the amount the reservation says.
  const result = await sendRefund(env, deps, reservation, request.reason);

  // 3. The outcome is written back, so a reservation never outlives the answer it was waiting for.
  const settled = await finishRefund(env, reservation.refundId, result);
  if (settled === null) {
    console.error(JSON.stringify({ msg: 'payment_alert', code: 'refund_unknown' }));
    return refusal('provider_unavailable', 503);
  }
  if (settled.state === 'unknown') console.error(JSON.stringify({ msg: 'payment_alert', code: 'refund_unknown' }));
  return { ok: true, value: { ok: true, refund_id: reservation.refundId, state: settled.state === 'succeeded' ? 'done' : settled.state, reversed_minor: settled.reversedMinor } };
}

// ---------------------------------------------------------------------------------------------
// Re-check: ask HandyPay once about an open row
// ---------------------------------------------------------------------------------------------

interface StaffCheckout {
  readonly status: CheckoutStatus;
  readonly sessionId: string | null;
  readonly view: CheckoutView;
}

/**
 * The staff read of one row, as the client-safe view. `payment_admin_get` carries the status and the amount;
 * `completed_at`, `failure_code` and `superseded_request` are shown when it carries them and are empty
 * otherwise (change request: the function should return them).
 */
function staffCheckoutOf(record: Record<string, unknown>): StaffCheckout | null {
  const status = oneOf(CHECKOUT_STATUSES, record.status);
  const purpose = record.purpose;
  const amount = boundedInteger(record.amount_minor, 0, Number.MAX_SAFE_INTEGER);
  const currency = record.currency;
  const completedAt = own(record, 'completed_at');
  const failureCode = own(record, 'failure_code');
  const sessionId = record.provider_session_id;
  if (status === null || !isUuid(record.id) || !isPaymentPurpose(purpose) || amount === null || !isCurrencyCode(currency)) return null;
  return {
    status,
    sessionId: isCheckoutSessionId(sessionId) ? sessionId : null,
    view: {
      id: record.id,
      purpose,
      state: toCheckoutState(status),
      amount_minor: amount,
      currency,
      completed_at: typeof completedAt === 'string' && Number.isFinite(Date.parse(completedAt)) ? completedAt : null,
      failure_code: isMachineToken(failureCode) ? failureCode : null,
      superseded_request: own(record, 'superseded_request') === true,
    },
  };
}

/** The same row the re-check needs both before and after the HandyPay read; `adminOnly` makes the database refuse a staff member who may merely look (L3-3). */
async function readStaffCheckout(env: PaymentsEnv, principal: CheckoutPrincipal, checkoutId: string): Promise<AdminOutcome<StaffCheckout>> {
  const outcome = await asStaff(env, principal, 'payment_admin_get', { p_checkout_id: checkoutId, p_admin_only: true });
  if (!outcome.ok) return outcome;
  const checkout = isRecord(outcome.value) ? staffCheckoutOf(outcome.value) : null;
  // A row that is not the one asked for is not an answer to this question.
  return checkout === null || checkout.view.id !== checkoutId ? refusal('provider_unavailable', 503) : { ok: true, value: checkout };
}

/** One HandyPay read per checkout per this many seconds, the member's return and this button share the one throttle. */
const RECHECK_THROTTLE_SECONDS = 10;

/**
 * Only an ADMIN can re-check (the read says so to the database): it spends a HandyPay request and may deliver a paid
 * checkout. It takes the same per-checkout slot as the member's return, and the request is charged to the `confirm` lane,
 * never to `manage`, which carries the member's cancel and the refunds (L3-3).
 */
export async function adminRecheck(env: PaymentsEnv, deps: PaymentsDeps, principal: CheckoutPrincipal, request: AdminRecheckRequest): Promise<AdminOutcome<AdminRecheckResponse>> {
  const first = await readStaffCheckout(env, principal, request.checkout_id);
  if (!first.ok) return first;
  let current = first.value;
  if (current.status === 'open' && current.sessionId !== null && (await takeRecheckSlot(env, request.checkout_id))) {
    await applySessionFromProvider(env, deps, request.checkout_id, current.sessionId, 'confirm');
    const fresh = await readStaffCheckout(env, principal, request.checkout_id);
    if (fresh.ok) current = fresh.value;
  }
  return { ok: true, value: { ok: true, checkout: current.view } };
}

/** True when the database grants the slot now. A failure of the database is "no": the button then answers with the row as it is. */
async function takeRecheckSlot(env: PaymentsEnv, checkoutId: string): Promise<boolean> {
  try {
    const touch = await paymentsServiceRpc(env, 'payment_touch_check', { p_checkout_id: checkoutId, p_min_interval_seconds: RECHECK_THROTTLE_SECONDS, p_evidence: false });
    return isRecord(touch) && touch.allowed === true;
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return false;
  }
}
