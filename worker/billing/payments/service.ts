/**
 * The only door from the Worker to the payment functions of the database (worker/billing/payments/).
 *
 * Three closed lists of `payment_*` function names, which are the same sets the SQL grants enforce
 * (DESIGN-FINAL Appendix 12.4; the ACL suite compares them with the catalog):
 *
 *   PAYMENTS_SERVICE_RPCS  called with the SERVICE-ROLE key: the webhook, the confirm and the sweeper
 *                          write what the member's own token must never be able to write;
 *   PAYMENTS_MEMBER_RPCS   called with the member's own JWT, so the database sees who is asking;
 *   PAYMENTS_STAFF_RPCS    called with a staff member's JWT, each function checking the role inside.
 *
 * `paymentsServiceRpc` is the one place that sends the service key, and it refuses any name outside the
 * first list BEFORE a request exists: a bug or an injection that picks a function name cannot turn the
 * key into a general-purpose database credential. The security gate pins the three literal lines below.
 *
 * Failures are typed (`PaymentRpcError`) and payload-free: the message is generic, the log line names the
 * function, the HTTP status and the SQLSTATE, never an argument, a row, the key or a token.
 */

import { isMachineToken } from '../handypay/untrusted';

/** The part of the environment an RPC needs. */
export interface RpcEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export const PAYMENTS_SERVICE_RPCS = new Set([
  'payment_attach_session', 'payment_attach_payment_intent', 'payment_fail_checkout', 'payment_resolve_subject', 'payment_touch_check',
  'payment_apply_payment_intent',
  'payment_apply_session', 'payment_apply_subscription', 'payment_flag_reversal', 'payment_finish_refund',
  'payment_event_claim', 'payment_event_take', 'payment_event_finish', 'payment_event_due',
  'payment_sweep_candidates', 'payment_subscription_candidates', 'payment_task_due', 'payment_task_finish',
  'payment_record_provider_health', 'payment_record_provider_failure', 'payment_provider_subscription_for_user',
  'payment_reconcile_subscriptions', 'payment_purge_events',
]);
export const PAYMENTS_MEMBER_RPCS = new Set([
  'payment_card_catalog', 'payment_begin_checkout', 'payment_begin_service_booking_checkout', 'payment_my_checkout', 'payment_my_card_subscription',
  'payment_card_catalog_business', 'payment_begin_business_checkout',
]);
export const PAYMENTS_STAFF_RPCS = new Set([
  'payment_admin_state', 'payment_admin_set_card', 'payment_admin_set_card_items', 'payment_admin_list',
  'payment_admin_list_events', 'payment_admin_begin_refund', 'payment_admin_resolve_refund', 'payment_admin_resolve',
  'payment_admin_get',
]);

/** One database call, answer included, unless the caller asks for a shorter deadline: the webhook claim must answer inside HandyPay's own ten seconds (webhook.ts). */
export const RPC_TIMEOUT_MS = 10_000;
/** The largest answer that is parsed; the payment functions return small objects, a candidate list at most. */
const MAX_RESPONSE_CHARS = 1024 * 1024;

/** PostgREST error codes are the SQLSTATE (five characters) or its own `PGRST…` (eight). */
const ERROR_CODE = /^[A-Za-z0-9]{5,8}$/;
/** SQLSTATE classes 22 (data exception) and 23 (integrity violation): the same input fails the same way every time. */
const DETERMINISTIC_CLASS = /^(?:22|23)/;

export type PaymentRpcErrorKind = 'refused' | 'not_found' | 'unauthorized' | 'unavailable';

export class PaymentRpcError extends Error {
  /** PT400 or a data/integrity error | PT404 | 42501 or a rejected JWT | anything else (network, timeout, 5xx, a shape we do not know). */
  readonly kind: PaymentRpcErrorKind;
  /** SQLSTATE class 22 or 23: a retry cannot fix it (the webhook claim retries once without its optional fields, then gives up). */
  readonly deterministic: boolean;
  /** The machine token of the payment functions (`card_unavailable`, `not_found`, …), else null. */
  readonly token: string | null;
  readonly fn: string;
  readonly status: number | null;

  constructor(fn: string, kind: PaymentRpcErrorKind, details: { status?: number | null; deterministic?: boolean; token?: string | null } = {}) {
    super(`payment rpc ${kind}`);
    this.name = 'PaymentRpcError';
    this.kind = kind;
    this.deterministic = details.deterministic ?? false;
    this.token = details.token ?? null;
    this.fn = fn;
    this.status = details.status ?? null;
  }
}

function errorFieldsOf(body: unknown): { code: string | null; message: string | null } {
  if (typeof body !== 'object' || body === null) return { code: null, message: null };
  const code = 'code' in body && typeof body.code === 'string' && ERROR_CODE.test(body.code) ? body.code : null;
  const message = 'message' in body && typeof body.message === 'string' ? body.message : null;
  return { code, message };
}

/**
 * The typed error for a non-2xx answer. Only the SQLSTATE and a machine token are read out of it; the rest of the body is dropped.
 * The payment functions raise PT400 (a refusal) and PT404 (a missing or foreign object) with the machine token as the message:
 * PostgREST turns a SQLSTATE `PTxyz` into the HTTP status xyz (docs.postgrest.org, references/errors), so only a real status may
 * be used there. A code such as PT001 would be the status 1, which no gateway can relay, and the refusal would reach this file
 * as a transport failure.
 */
function failureOf(fn: string, status: number, body: unknown): PaymentRpcError {
  const { code, message } = errorFieldsOf(body);
  const token = code !== null && (code === 'PT400' || code === 'PT404' || code === '42501') && message !== null && isMachineToken(message) ? message : null;
  const deterministic = code !== null && DETERMINISTIC_CLASS.test(code);
  let kind: PaymentRpcErrorKind = 'unavailable';
  if (code === 'PT400' || deterministic) kind = 'refused';
  else if (code === 'PT404') kind = 'not_found';
  else if (code === '42501' || status === 401) kind = 'unauthorized';
  console.error(JSON.stringify({ msg: 'payment_rpc_failed', fn, status, code }));
  return new PaymentRpcError(fn, kind, { status, deterministic, token });
}

interface RpcCredential {
  /** Sent as the Authorization bearer. */
  readonly bearer: string;
  /** Sent as the apikey header. */
  readonly apikey: string;
}

async function callRpc(
  env: RpcEnv,
  credential: RpcCredential,
  fn: string,
  args: Readonly<Record<string, unknown>>,
  fetchImpl: typeof fetch | undefined,
  timeoutMs: number,
): Promise<unknown> {
  const send = fetchImpl ?? fetch;
  let response: Response;
  let text: string;
  try {
    response = await send(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${credential.bearer}`, apikey: credential.apikey },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await response.text();
  } catch {
    console.error(JSON.stringify({ msg: 'payment_rpc_failed', fn, status: null, code: null }));
    throw new PaymentRpcError(fn, 'unavailable');
  }
  if (text.length > MAX_RESPONSE_CHARS) throw new PaymentRpcError(fn, 'unavailable', { status: response.status });
  let body: unknown = null;
  if (text !== '') {
    try {
      body = JSON.parse(text);
    } catch {
      if (response.ok) throw new PaymentRpcError(fn, 'unavailable', { status: response.status });
    }
  }
  if (!response.ok) throw failureOf(fn, response.status, body);
  return body;
}

/** A payment function that only the Worker may call, with the service-role key. Throws a plain Error for a name outside the list (a bug), a PaymentRpcError for everything the database or the network does. */
export async function paymentsServiceRpc(
  env: RpcEnv,
  fn: string,
  args: Readonly<Record<string, unknown>>,
  fetchImpl?: typeof fetch,
  timeoutMs: number = RPC_TIMEOUT_MS,
): Promise<unknown> {
  if (!PAYMENTS_SERVICE_RPCS.has(fn)) throw new Error(`payments service rpc not allowed: ${fn}`);
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (typeof key !== 'string' || key === '') throw new PaymentRpcError(fn, 'unavailable');
  return callRpc(env, { bearer: key, apikey: key }, fn, args, fetchImpl, timeoutMs);
}

/** A payment function called AS the member or the staff member whose token it is, so the database decides who they are. */
export async function memberRpc(env: RpcEnv, token: string, fn: string, args: Readonly<Record<string, unknown>>, fetchImpl?: typeof fetch): Promise<unknown> {
  if (!PAYMENTS_MEMBER_RPCS.has(fn) && !PAYMENTS_STAFF_RPCS.has(fn)) throw new Error(`payments member rpc not allowed: ${fn}`);
  if (typeof token !== 'string' || token === '') throw new PaymentRpcError(fn, 'unauthorized');
  return callRpc(env, { bearer: token, apikey: env.SUPABASE_ANON_KEY }, fn, args, fetchImpl, RPC_TIMEOUT_MS);
}
