/**
 * The router of the card payments (worker/billing/payments/): the one entry the Worker calls for
 * `/api/credits/checkout`, `/api/credits/webhook`, `/api/billing/{subscribe,confirm,methods,cancel}` and
 * `/api/billing/admin/*`. Every other path answers `null` and is somebody else's.
 *
 * The same order for every route, and every step is a test:
 *
 *   1. the path and the method: a known path with another method is 405 (`Allow`), an unknown path under
 *      `/api/billing/admin/` is 404 - both before anything is read, checked or sent anywhere;
 *   2. the webhook has no session: its only credential is its HMAC (webhook.ts);
 *   3. everything else: a Bearer token the Auth service confirms (`getUserIdFresh`), else 401 with no call to
 *      the database or to HandyPay;
 *   4. the card entry points: the HandyPay secrets exist (else `card_unavailable`, no database call);
 *   5. the per-member limiter (and, for a checkout, the per-IP one), fail-closed;
 *   6. the body, read bounded (4 KiB) and checked field by field - a client-sent amount does not exist here;
 *   7. the return origin: the page the member is on decides where HandyPay sends them back;
 *   8. the module that owns the route.
 *
 * Errors have one body for every route, `{error, code, retry_after?}`: `code` is what the new client maps to
 * its dictionary; `error` is the sentence old tabs already know and the new client ignores.
 */

import type { PaymentErrorBody, PaymentErrorCode } from '../../../src/lib/paymentContract';
import { resolveHandyPayConfig } from '../handypay/config';
import { isRecord, own } from '../handypay/untrusted';
import {
  adminEvents, adminItems, adminPayments, adminRecheck, adminRefund, adminResolve, adminResolveRefund, adminState, adminSwitch,
  parseEventsQuery, parseItemsRequest, parsePaymentsQuery, parseRecheckRequest, parseRefundRequest, parseResolveRefundRequest, parseResolveRequest, parseSwitchRequest,
  type AdminOutcome,
} from './admin';
import { cancelMyCardSubscription } from './cancel';
import { createCardCheckout, type CheckoutPrincipal } from './checkout';
import { confirmCheckout } from './confirm';
import type { PaymentsDeps, PaymentsEnv } from './env';
import { returnTargetFor } from './gate';
import { cardMethods, isMethodsPurpose } from './methods';
import { isUuid } from './process';
import { handleHandyPayWebhook } from './webhook';

// ---------------------------------------------------------------------------------------------
// Numbers, each once
// ---------------------------------------------------------------------------------------------

/** A JSON body of the main app: an id, a note, a list of ids. The Ads deposit has its own, smaller one. */
const JSON_BODY_MAX_BYTES = 4096;

interface Limit {
  /** The bucket: `<kind>:<subject>` in the rate limiter. */
  readonly kind: string;
  readonly windowSeconds: number;
  readonly max: number;
}

const LIMITS = {
  checkout: { kind: 'checkout', windowSeconds: 3600, max: 10 },
  checkoutIp: { kind: 'checkout-ip', windowSeconds: 3600, max: 20 },
  confirm: { kind: 'billing-confirm', windowSeconds: 600, max: 30 },
  methods: { kind: 'billing-methods', windowSeconds: 60, max: 60 },
  cancel: { kind: 'billing-cancel', windowSeconds: 3600, max: 10 },
  admin: { kind: 'billing-admin', windowSeconds: 600, max: 60 },
  refund: { kind: 'billing-refund', windowSeconds: 3600, max: 20 },
} as const satisfies Record<string, Limit>;

const WEBHOOK_PATH = '/api/credits/webhook';
const ADMIN_PREFIX = '/api/billing/admin/';

// ---------------------------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------------------------

/** The sentence old tabs already show for each code. The new client maps `code` to its own dictionary and ignores these. */
const SENTENCES: Readonly<Record<PaymentErrorCode, string>> = {
  unauthorized: 'Invalid or expired session.',
  invalid_request: 'Invalid request body.',
  too_large: 'Request body too large.',
  forbidden: 'Forbidden.',
  not_found: 'Not found.',
  no_card_subscription: 'No card subscription.',
  card_unavailable: 'Os pagamentos com cartão ainda não estão configurados. Usa o pedido pela conversa de apoio.',
  already_subscribed: 'Já tens uma subscrição ativa.',
  checkout_in_progress: 'Já existe um pagamento em curso. Tenta novamente daqui a pouco.',
  rate_limited: 'Demasiadas tentativas de compra. Tenta novamente daqui a pouco.',
  provider_unavailable: 'Não foi possível iniciar o pagamento. Tenta novamente.',
};

function failure(deps: PaymentsDeps, code: PaymentErrorCode, status: number, retryAfter?: number): Response {
  const body: PaymentErrorBody = { error: SENTENCES[code], code, ...(code === 'rate_limited' && retryAfter !== undefined ? { retry_after: retryAfter } : {}) };
  return deps.json(body, status, retryAfter === undefined ? {} : { 'Retry-After': String(retryAfter) });
}

const methodNotAllowed = (deps: PaymentsDeps, allowed: string): Response => deps.json({ error: 'Method not allowed.' }, 405, { Allow: allowed });

function answer(deps: PaymentsDeps, outcome: { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly code: PaymentErrorCode; readonly status: number; readonly retryAfter?: number }): Response {
  return outcome.ok ? deps.json(outcome.value) : failure(deps, outcome.code, outcome.status, outcome.retryAfter);
}

// ---------------------------------------------------------------------------------------------
// What every authenticated route shares
// ---------------------------------------------------------------------------------------------

interface Call {
  readonly request: Request;
  readonly url: URL;
  readonly env: PaymentsEnv;
  readonly deps: PaymentsDeps;
  readonly principal: CheckoutPrincipal;
}

async function authenticate(request: Request, deps: PaymentsDeps): Promise<CheckoutPrincipal | null> {
  const token = deps.getBearerToken(request);
  if (token === null) return null;
  const userId = await deps.getUserIdFresh(token);
  return userId === null ? null : { userId, accessToken: token };
}

/** False when the limiter says no, or cannot say: it gates paid work and fails closed. */
function allowed(call: Call, limit: Limit, subject: string = call.principal.userId): Promise<boolean> {
  return call.deps.allowRateLimit(subject, limit.kind, limit.windowSeconds, limit.max);
}

const tooMany = (call: Call, limit: Limit): Response => failure(call.deps, 'rate_limited', 429, limit.windowSeconds);

/** The bounded JSON body, or the answer that refuses it. */
async function readBody(call: Call): Promise<unknown> {
  try {
    return await call.deps.readBoundedJson(call.request, JSON_BODY_MAX_BYTES);
  } catch (error) {
    return error instanceof RangeError ? failure(call.deps, 'too_large', 413) : failure(call.deps, 'invalid_request', 400);
  }
}

// ---------------------------------------------------------------------------------------------
// The member's routes
// ---------------------------------------------------------------------------------------------

/** `POST /api/credits/checkout`, `/api/billing/subscribe`, `/api/bookings/checkout`: same card start, different id field. */
function startCheckout(
  purpose: 'credit_pack' | 'ai_plan' | 'service_booking',
  field: 'package_id' | 'plan_id' | 'booking_id',
): (call: Call) => Promise<Response> {
  return async (call) => {
    const { deps, env, principal } = call;
    // Closed before anything is spent: no secrets, no card, and no database call to find that out.
    if (resolveHandyPayConfig(env) === null) return failure(deps, 'card_unavailable', 503);
    if (!(await allowed(call, LIMITS.checkout))) return tooMany(call, LIMITS.checkout);
    if (!(await allowed(call, LIMITS.checkoutIp, deps.clientIp(call.request)))) return tooMany(call, LIMITS.checkoutIp);
    const body = await readBody(call);
    if (body instanceof Response) return body;
    const itemId = isRecord(body) ? own(body, field) : undefined;
    if (!isUuid(itemId)) return failure(deps, 'invalid_request', 400);
    // The page the member is on is where HandyPay sends them back: any other origin has no way to return.
    const target = returnTargetFor(call.url);
    if (target === null) return failure(deps, 'card_unavailable', 409);
    return answer(deps, await createCardCheckout(env, deps, principal, { purpose, itemId }, target));
  };
}

async function confirm(call: Call): Promise<Response> {
  if (!(await allowed(call, LIMITS.confirm))) return tooMany(call, LIMITS.confirm);
  const body = await readBody(call);
  if (body instanceof Response) return body;
  const checkoutId = isRecord(body) ? own(body, 'checkout_id') : undefined;
  if (!isUuid(checkoutId)) return failure(call.deps, 'invalid_request', 400);
  return answer(call.deps, await confirmCheckout(call.env, call.deps, call.principal, checkoutId));
}

async function methods(call: Call): Promise<Response> {
  if (!(await allowed(call, LIMITS.methods))) return tooMany(call, LIMITS.methods);
  const purpose = call.url.searchParams.get('purpose');
  if (!isMethodsPurpose(purpose)) return failure(call.deps, 'invalid_request', 400);
  return answer(call.deps, await cardMethods(call.env, call.principal, purpose, returnTargetFor(call.url)));
}

async function cancel(call: Call): Promise<Response> {
  if (!(await allowed(call, LIMITS.cancel))) return tooMany(call, LIMITS.cancel);
  const body = await readBody(call);
  if (body instanceof Response) return body;
  if (!isRecord(body)) return failure(call.deps, 'invalid_request', 400);
  return answer(call.deps, await cancelMyCardSubscription(call.env, call.deps, call.principal));
}

// ---------------------------------------------------------------------------------------------
// The staff's routes
// ---------------------------------------------------------------------------------------------

/** A staff route that reads a JSON body: limit, read, check, run. */
function staffWrite<Input>(
  limit: Limit,
  parse: (body: unknown) => Input | null,
  run: (call: Call, input: Input) => Promise<AdminOutcome<unknown>>,
): (call: Call) => Promise<Response> {
  return async (call) => {
    if (!(await allowed(call, limit))) return tooMany(call, limit);
    const body = await readBody(call);
    if (body instanceof Response) return body;
    const input = parse(body);
    return input === null ? failure(call.deps, 'invalid_request', 400) : answer(call.deps, await run(call, input));
  };
}

/** A staff route that reads the query string. */
function staffRead<Query>(
  parse: (params: URLSearchParams) => Query | null,
  run: (call: Call, query: Query) => Promise<AdminOutcome<unknown>>,
): (call: Call) => Promise<Response> {
  return async (call) => {
    if (!(await allowed(call, LIMITS.admin))) return tooMany(call, LIMITS.admin);
    const query = parse(call.url.searchParams);
    return query === null ? failure(call.deps, 'invalid_request', 400) : answer(call.deps, await run(call, query));
  };
}

// ---------------------------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------------------------

interface Route {
  readonly method: 'GET' | 'POST';
  readonly run: (call: Call) => Promise<Response>;
}

const ROUTES: ReadonlyMap<string, Route> = new Map<string, Route>([
  ['/api/credits/checkout', { method: 'POST', run: startCheckout('credit_pack', 'package_id') }],
  ['/api/billing/subscribe', { method: 'POST', run: startCheckout('ai_plan', 'plan_id') }],
  ['/api/bookings/checkout', { method: 'POST', run: startCheckout('service_booking', 'booking_id') }],
  ['/api/billing/confirm', { method: 'POST', run: confirm }],
  ['/api/billing/methods', { method: 'GET', run: methods }],
  ['/api/billing/cancel', { method: 'POST', run: cancel }],
  [`${ADMIN_PREFIX}state`, { method: 'GET', run: staffRead(() => ({}), (call) => adminState(call.env, call.principal)) }],
  [`${ADMIN_PREFIX}payments`, { method: 'GET', run: staffRead(parsePaymentsQuery, (call, query) => adminPayments(call.env, call.principal, query)) }],
  [`${ADMIN_PREFIX}events`, { method: 'GET', run: staffRead(parseEventsQuery, (call, query) => adminEvents(call.env, call.principal, query)) }],
  [`${ADMIN_PREFIX}switch`, { method: 'POST', run: staffWrite(LIMITS.admin, parseSwitchRequest, (call, request) => adminSwitch(call.env, call.principal, request)) }],
  [`${ADMIN_PREFIX}items`, { method: 'POST', run: staffWrite(LIMITS.admin, parseItemsRequest, (call, request) => adminItems(call.env, call.principal, request)) }],
  [`${ADMIN_PREFIX}refund`, { method: 'POST', run: staffWrite(LIMITS.refund, parseRefundRequest, (call, request) => adminRefund(call.env, call.deps, call.principal, request)) }],
  [`${ADMIN_PREFIX}refund/resolve`, { method: 'POST', run: staffWrite(LIMITS.refund, parseResolveRefundRequest, (call, request) => adminResolveRefund(call.env, call.principal, request)) }],
  [`${ADMIN_PREFIX}resolve`, { method: 'POST', run: staffWrite(LIMITS.admin, parseResolveRequest, (call, request) => adminResolve(call.env, call.principal, request)) }],
  [`${ADMIN_PREFIX}recheck`, { method: 'POST', run: staffWrite(LIMITS.admin, parseRecheckRequest, (call, request) => adminRecheck(call.env, call.deps, call.principal, request)) }],
]);

export async function handlePaymentsRequest(request: Request, url: URL, env: PaymentsEnv, deps: PaymentsDeps): Promise<Response | null> {
  const path = url.pathname;
  if (path === WEBHOOK_PATH) {
    return request.method === 'POST' ? handleHandyPayWebhook(request, env, deps) : methodNotAllowed(deps, 'POST');
  }
  const route = ROUTES.get(path);
  if (route === undefined) return path.startsWith(ADMIN_PREFIX) ? failure(deps, 'not_found', 404) : null;
  if (request.method !== route.method) return methodNotAllowed(deps, route.method);

  const principal = await authenticate(request, deps);
  if (principal === null) return failure(deps, 'unauthorized', 401);
  return route.run({ request, url, env, deps, principal });
}
