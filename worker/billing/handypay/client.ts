/**
 * The HandyPay REST client (worker/billing/handypay/): ten calls, each returning a validated typed
 * model or throwing a HandyPayError.
 *
 * What it does for every call, in this order:
 *   1. checks the REQUEST (requests.ts) — a bad input throws before anything else happens;
 *   2. asks the injected budget for permission (HandyPay allows 1 000 requests per hour per key and
 *      answers 429 beyond it) — a "no" throws `budget_exhausted` WITHOUT touching the network;
 *   3. sends JSON with `Authorization: Bearer` and `Accept` — nothing else identifies us — under
 *      `AbortSignal.timeout`, never following a redirect;
 *   4. reads at most 1 MiB of the answer, parses the envelope strictly and maps `data` through the
 *      endpoint's own mapper (responses.ts); anything unusable is `invalid_response` — including an
 *      answer about another session or subscription than the one asked for.
 *
 * What it deliberately does not do:
 *   - RETRY. HandyPay documents no idempotency for creating a session, so repeating a create after a
 *     timeout could open a second one; whether to retry, and what to do with a 429's
 *     `retryAfterSeconds`, is the caller's decision.
 *   - STORE or LOG anything. The key lives in a closure, not on the returned object. Errors carry a
 *     generic message, a sanitised code and a request id (errors.ts). The optional `onCall` hook gets
 *     the endpoint's name, the method, the status and the duration — no URL, header or body.
 *   - Trust a URL it is given back: a created session must carry a checkout URL on the allowlist
 *     (src/lib/trustedCheckout.ts) or the call fails.
 *
 * `fetch` is injected so tests need no network (testkit.ts has an in-memory HandyPay).
 */

import { isHandyPayApiKey } from './config';
import { HandyPayError, kindForStatus, parseRetryAfter, UNTRUSTED_CHECKOUT_HOST_CODE } from './errors';
import {
  cancelBody,
  listSubscriptionsQuery,
  paymentIntentBody,
  paymentSessionBody,
  refundBody,
  requireDisputeId,
  requirePaymentIntentId,
  requireSessionId,
  requireSubscriptionId,
  subscriptionSessionBody,
  type CancelSubscriptionOptions,
  type CreatePaymentIntentInput,
  type CreatePaymentSessionInput,
  type CreateRefundInput,
  type CreateSubscriptionSessionInput,
  type ListSubscriptionsInput,
} from './requests';
import {
  parseCheckoutSession,
  parseCreatedCheckoutSession,
  parseCreatedPaymentIntent,
  parseDispute,
  parseEnvelope,
  parsePaymentIntent,
  parseRefund,
  parseSubscription,
  parseSubscriptionPage,
  parseWebhookEndpoints,
  UntrustedCheckoutHost,
  type CreatedCheckoutSession,
  type CreatedPaymentIntent,
  type HandyPayCheckoutSession,
  type HandyPayDispute,
  type HandyPayPaymentIntent,
  type HandyPayRefund,
  type HandyPaySubscription,
  type HandyPaySubscriptionPage,
  type HandyPayWebhookEndpoint,
} from './responses';

/** Base URL of the API (the OpenAPI's server plus its version). Named here and nowhere else. */
export const DEFAULT_HANDYPAY_BASE_URL = 'https://api.handypay.me/api/v1';
/** The largest answer that is read at all; the OpenAPI's own request limit is the same 1 MiB. */
export const MAX_RESPONSE_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;

/**
 * What a request is for, so one shared budget can keep a reserve: new checkout sessions are the
 * calls a flood can multiply, `read` is verifying something already paid, `manage` is acting on an
 * existing subscription or payment.
 */
export type RequestKind = 'create' | 'read' | 'manage';

/**
 * Permission to make ONE request. The flows inject a budget shared across every isolate (HandyPay
 * counts per key, not per Worker); this module owns no storage. `false` — or a budget that throws —
 * means no request is made.
 */
export interface RequestBudget {
  take(kind: RequestKind): Promise<boolean>;
}

/** The part of `fetch` this client uses, so a test can supply its own. The global `fetch` fits. */
export interface HandyPayRequestInit {
  readonly method: 'GET' | 'POST';
  readonly headers: Record<string, string>;
  readonly body?: string;
  readonly signal: AbortSignal;
  readonly redirect: 'manual';
}
export type HandyPayFetch = (url: string, init: HandyPayRequestInit) => Promise<Response>;

/** One finished call, for metrics. `status` is null when no HTTP answer arrived (network, timeout). */
export interface HandyPayCall {
  readonly endpoint: string;
  readonly method: 'GET' | 'POST';
  readonly status: number | null;
  readonly ms: number;
}

export interface HandyPayClientOptions {
  apiKey: string;
  fetch?: HandyPayFetch;
  /** An https URL; default DEFAULT_HANDYPAY_BASE_URL. */
  baseUrl?: string;
  /** Per call, answer included. 1 to 60 000; default 15 000. */
  timeoutMs?: number;
  budget?: RequestBudget;
  onCall?: (call: HandyPayCall) => void;
}

export interface HandyPayClient {
  /** POST /payment-sessions — a one-time checkout. The returned `url` is on the checkout allowlist. */
  createPaymentSession(input: CreatePaymentSessionInput): Promise<CreatedCheckoutSession>;
  /** GET /payment-sessions/{id} — the authoritative state of a session; a completed one stays readable. */
  getPaymentSession(id: string): Promise<HandyPayCheckoutSession>;
  /** POST /payment-intents — embedded Payment Element credentials (client secret stays short-lived). */
  createPaymentIntent(input: CreatePaymentIntentInput): Promise<CreatedPaymentIntent>;
  /** GET /payment-intents/{id} — status without the client secret. */
  getPaymentIntent(id: string): Promise<HandyPayPaymentIntent>;
  /** POST /subscription-sessions — a subscription checkout from an inline price (no catalogue entry). */
  createSubscriptionSession(input: CreateSubscriptionSessionInput): Promise<CreatedCheckoutSession>;
  /** GET /subscriptions/{id}. */
  getSubscription(id: string): Promise<HandyPaySubscription>;
  /**
   * GET /subscriptions — one page. Without `status` the vendor lists ACTIVE subscriptions only, so a sweep that
   * must see past_due and canceled ones passes `status: 'all'`. One request per page.
   */
  listSubscriptions(input?: ListSubscriptionsInput): Promise<HandyPaySubscriptionPage>;
  /** POST /subscriptions/{id}/cancel — at the end of the period unless `atPeriodEnd` is false. */
  cancelSubscription(id: string, options?: CancelSubscriptionOptions): Promise<HandyPaySubscription>;
  /** POST /subscriptions/{id}/resume — undoes a scheduled cancellation. */
  resumeSubscription(id: string): Promise<HandyPaySubscription>;
  /** GET /disputes/{id} — links a chargeback to its payment intent and charge; the webhook event alone does not. */
  getDispute(id: string): Promise<HandyPayDispute>;
  /** POST /refunds. Not idempotent beyond the vendor's own "already refunded" refusal: never retry it blindly. */
  createRefund(input: CreateRefundInput): Promise<HandyPayRefund>;
  /** GET /webhook-endpoints — the health poll: a deactivated endpoint stops delivering without a word. */
  listWebhookEndpoints(): Promise<readonly HandyPayWebhookEndpoint[]>;
}

interface Call<T> {
  readonly endpoint: string;
  readonly kind: RequestKind;
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly body?: unknown;
  readonly parse: (data: unknown) => T | null;
}

/** https, no credentials, no query, no fragment; returned without a trailing slash. Misuse is a programming error, not a HandyPayError. */
function normalizeBaseUrl(raw: string): string {
  const fail = (): never => {
    throw new TypeError('HandyPay: baseUrl must be an absolute https URL without credentials, query or fragment');
  };
  if (typeof raw !== 'string' || raw !== raw.trim() || /\s/u.test(raw)) return fail();
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return fail();
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') return fail();
  // Not replace(/\/+$/, ''): that re-scans a long run of slashes from every one of them (quadratic).
  let end = parsed.pathname.length;
  while (end > 0 && parsed.pathname[end - 1] === '/') end -= 1;
  return `${parsed.origin}${parsed.pathname.slice(0, end)}`;
}

/** Only our own `AbortSignal.timeout` aborts a call, so either abort name means it ran out of time. */
function isTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

/**
 * The answer's body as text, or null when there is nothing usable: more than MAX_RESPONSE_BYTES
 * (refused from Content-Length when declared, and counted while streaming when not — the rest is
 * never read), or not UTF-8. A stream that fails mid-way throws and is classified by the caller.
 */
async function readBoundedText(response: Response): Promise<string | null> {
  const declared = response.headers.get('Content-Length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    return null;
  }
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk: Uint8Array = value;
      total += chunk.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

/** The result of one finished exchange: the model, or the error that names what went wrong. */
function interpret<T>(call: Call<T>, response: Response, text: string | null): T {
  const envelope = text === null ? null : parseEnvelope(text);
  const failure = envelope !== null && !envelope.success ? envelope : null;
  const requestId = envelope === null ? null : envelope.requestId;
  if (response.ok) {
    if (envelope !== null && envelope.success) {
      let model: T | null;
      try {
        model = call.parse(envelope.data);
      } catch (error) {
        if (!(error instanceof UntrustedCheckoutHost)) throw error;
        throw new HandyPayError('invalid_response', call.endpoint, { status: response.status, code: UNTRUSTED_CHECKOUT_HOST_CODE, requestId, host: error.host });
      }
      if (model !== null) return model;
    }
    throw new HandyPayError('invalid_response', call.endpoint, { status: response.status, code: failure?.code, requestId });
  }
  throw new HandyPayError(kindForStatus(response.status), call.endpoint, {
    status: response.status,
    code: failure?.code,
    requestId,
    retryAfterSeconds: parseRetryAfter(response.headers.get('Retry-After'), Date.now()),
  });
}

/**
 * A mapper that also insists the answer is about the object that was asked for. A call that reads or
 * changes one session or subscription hands back that object's status, amount and metadata, and the
 * caller trusts them for ITS order: an answer about another object — however well formed — is not usable.
 */
function about<T extends { readonly id: string }>(id: string, parse: (data: unknown) => T | null): (data: unknown) => T | null {
  return (data: unknown): T | null => {
    const model = parse(data);
    return model !== null && model.id === id ? model : null;
  };
}

export function createHandyPayClient(options: HandyPayClientOptions): HandyPayClient {
  const { apiKey, budget, onCall } = options;
  if (!isHandyPayApiKey(apiKey)) throw new TypeError('HandyPay: apiKey is not a HandyPay API key');
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_HANDYPAY_BASE_URL);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new TypeError(`HandyPay: timeoutMs must be an integer from 1 to ${MAX_TIMEOUT_MS}`);
  }
  const transport: HandyPayFetch = options.fetch ?? ((url, init) => fetch(url, init));

  async function mayRequest(kind: RequestKind): Promise<boolean> {
    if (budget === undefined) return true;
    try {
      return (await budget.take(kind)) === true;
    } catch {
      return false;
    }
  }

  function report(call: Call<unknown>, status: number | null, startedAt: number): void {
    if (onCall === undefined) return;
    try {
      onCall({ endpoint: call.endpoint, method: call.method, status, ms: Date.now() - startedAt });
    } catch {
      // A metrics hook must never be able to fail a payment.
    }
  }

  async function execute<T>(call: Call<T>): Promise<T> {
    if (!(await mayRequest(call.kind))) throw new HandyPayError('budget_exhausted', call.endpoint);

    const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' };
    let body: string | undefined;
    if (call.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(call.body);
    }

    const startedAt = Date.now();
    let status: number | null = null;
    let response: Response;
    let text: string | null;
    try {
      response = await transport(`${baseUrl}${call.path}`, { method: call.method, headers, body, signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
      status = response.status;
      text = await readBoundedText(response);
    } catch (error) {
      report(call, status, startedAt);
      throw new HandyPayError(isTimeout(error) ? 'timeout' : 'unavailable', call.endpoint, { status });
    }
    report(call, status, startedAt);
    return interpret(call, response, text);
  }

  // Every method is async so that a bad argument REJECTS, like every other failure, instead of throwing before a promise exists.
  return Object.freeze({
    createPaymentSession: async (input) =>
      execute({ endpoint: 'createPaymentSession', kind: 'create', method: 'POST', path: '/payment-sessions', body: paymentSessionBody(input), parse: parseCreatedCheckoutSession }),

    getPaymentSession: async (id) => {
      const sessionId = requireSessionId('getPaymentSession', id);
      return execute({ endpoint: 'getPaymentSession', kind: 'read', method: 'GET', path: `/payment-sessions/${sessionId}`, parse: about(sessionId, parseCheckoutSession) });
    },

    createPaymentIntent: async (input) =>
      execute({ endpoint: 'createPaymentIntent', kind: 'create', method: 'POST', path: '/payment-intents', body: paymentIntentBody(input), parse: parseCreatedPaymentIntent }),

    getPaymentIntent: async (id) => {
      const paymentIntentId = requirePaymentIntentId('getPaymentIntent', id);
      return execute({ endpoint: 'getPaymentIntent', kind: 'read', method: 'GET', path: `/payment-intents/${paymentIntentId}`, parse: about(paymentIntentId, parsePaymentIntent) });
    },

    createSubscriptionSession: async (input) =>
      execute({ endpoint: 'createSubscriptionSession', kind: 'create', method: 'POST', path: '/subscription-sessions', body: subscriptionSessionBody(input), parse: parseCreatedCheckoutSession }),

    getSubscription: async (id) => {
      const subscriptionId = requireSubscriptionId('getSubscription', id);
      return execute({ endpoint: 'getSubscription', kind: 'read', method: 'GET', path: `/subscriptions/${subscriptionId}`, parse: about(subscriptionId, parseSubscription) });
    },

    listSubscriptions: async (input = {}) =>
      execute({ endpoint: 'listSubscriptions', kind: 'read', method: 'GET', path: `/subscriptions${listSubscriptionsQuery(input)}`, parse: parseSubscriptionPage }),

    cancelSubscription: async (id, cancelOptions = {}) => {
      const subscriptionId = requireSubscriptionId('cancelSubscription', id);
      return execute({
        endpoint: 'cancelSubscription',
        kind: 'manage',
        method: 'POST',
        path: `/subscriptions/${subscriptionId}/cancel`,
        body: cancelBody(cancelOptions),
        parse: about(subscriptionId, parseSubscription),
      });
    },

    resumeSubscription: async (id) => {
      const subscriptionId = requireSubscriptionId('resumeSubscription', id);
      return execute({ endpoint: 'resumeSubscription', kind: 'manage', method: 'POST', path: `/subscriptions/${subscriptionId}/resume`, parse: about(subscriptionId, parseSubscription) });
    },

    getDispute: async (id) => {
      const disputeId = requireDisputeId('getDispute', id);
      return execute({ endpoint: 'getDispute', kind: 'read', method: 'GET', path: `/disputes/${disputeId}`, parse: about(disputeId, parseDispute) });
    },

    createRefund: async (input) =>
      execute({ endpoint: 'createRefund', kind: 'manage', method: 'POST', path: '/refunds', body: refundBody(input), parse: parseRefund }),

    listWebhookEndpoints: async () =>
      execute({ endpoint: 'listWebhookEndpoints', kind: 'read', method: 'GET', path: '/webhook-endpoints', parse: parseWebhookEndpoints }),
  } satisfies HandyPayClient);
}
