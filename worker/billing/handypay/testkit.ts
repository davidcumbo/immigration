/**
 * Test-only: a stand-in for HandyPay, the contract's fixtures as typed objects, and a signer for
 * webhook deliveries. Imported by tests only; nothing in a Worker bundle imports it.
 *
 * Every field of every response the fake produces is tagged where it is built:
 *   SPEC     stated in the OpenAPI (C:/tmp/handypay-notes/contract/openapi.json), field and type
 *   DOC      stated in the vendor's prose documentation
 *   ASSUMED  invented here: ids, hosts, value vocabularies the vendor leaves open, semantics
 *            borrowed from Stripe. A test that passes on an ASSUMED value proves nothing about
 *            HandyPay — it proves the client copes with that value.
 * The fixtures are the ones in 01-contract.md section 5 (values copied), except that the checkout host
 * is one the allowlist trusts instead of the contract's `.invalid` placeholder.
 *
 * Nothing here is a real credential. Keys and secrets are obviously fake on purpose.
 */

import type { HandyPayFetch, HandyPayRequestInit, RequestBudget, RequestKind } from './client';
import type { HandyPayEventType } from './events';
import { isRecord } from './untrusted';

export const TEST_API_KEY = 'hp_test_FAKE-KEY-NOT-A-REAL-CREDENTIAL';
export const TEST_LIVE_API_KEY = 'hp_live_FAKE-KEY-NOT-A-REAL-CREDENTIAL';
export const TEST_WEBHOOK_SECRET = 'hp-test-fixture-endpoint-secret-NOT-A-REAL-SECRET';
export const TEST_WEBHOOK_SECRET_PREVIOUS = 'hp-test-fixture-previous-secret-NOT-A-REAL-SECRET';
/** The fake's clock, Unix seconds: the `created` of the fixtures' sessions. */
export const FAKE_NOW = 1793447100;

/** A host the checkout allowlist trusts (ASSUMED: nobody has observed HandyPay's real one). */
export const TRUSTED_CHECKOUT_ORIGIN = 'https://checkout.handypay.me';
/** A host it does not. */
export const UNTRUSTED_CHECKOUT_ORIGIN = 'https://checkout.evil.example';

export const FIXTURE_IDS = Object.freeze({
  order: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
  adPayment: 'e5b0c3a7-2d14-4f9a-a6c8-91b7d3f0e254',
  user: '3f2b8c1e-6a9d-4b0f-8e2a-5d7c1a9b4e60',
  plan: 'a1d4f6b2-9c3e-4e57-b8a0-2f6d1c8e7b35',
  session: 'cs_test_bZM1pgbnVRLRmTD6bpNWRO15EHu1iJLgpwaJlybDBkNLrWzhrszmzi1Tia',
  paymentIntent: 'pi_A8BFDz5rcrmofZaHAheimyYl',
  subscriptionSession: 'cs_test_TOpu2nTCCKJQRklxdkmcayFnejQBknXrbrxoFnI6hERUTvaPV1E3T7jNdx',
  trialSession: 'cs_test_voeFbk2LH5byqqW8eiA29NBbxlUyfI9rUPSMQLQ9gNWvBvcXUBfjC4OMCE',
  adSession: 'cs_test_bM76NEl8d9m1DieMAfgZevsI73lzOZj260uMjHZGvbKWwRY3qBLgcNpb6g',
  adPaymentIntent: 'pi_e6OXEoMYXrMyk7HOJhSYldjk',
  charge: 'ch_BrqdPgf9UXI5evKtGbTt4F97',
  dispute: 'dp_z01vU6sJUPlbZJpH8KdtEXCz',
  customer: 'cus_rmPkskDztxHU04',
  subscription: 'sub_tAsn2XBtw94DgyX51DaLsTDH',
  pastDueSubscription: 'sub_F4SAWZBHVLLnzLsXqkWLEQKi',
  canceledSubscription: 'sub_AcypljtRJ0uoKsJHW2EJodLg',
  cancelScheduledSubscription: 'sub_0i9TzCcEwhjZzbxSv0OO7s4O',
  price: 'price_UxIpv52ksc09xNnHWKzk7hHj',
  product: 'prod_trdDY9dNzr1aLw',
});

// ---------------------------------------------------------------------------------------------
// Wire shapes (what the API sends), and the REST fixtures
// ---------------------------------------------------------------------------------------------

// Type aliases, not interfaces: a fixture of one of these is also read as a plain `Record<string, unknown>`
// (an event's resource), which an interface would not allow.
export type WireCheckoutSession = {
  id: string; // SPEC (^cs_)
  url: string | null; // SPEC (uri, nullable); null once complete or expired is ASSUMED
  status: string | null; // SPEC field, ASSUMED values (open, complete, expired)
  payment_status: string; // SPEC field, ASSUMED values (paid, unpaid, no_payment_required)
  amount_total: number | null; // SPEC
  currency: string | null; // SPEC field, ASSUMED lower case
  customer: string | null; // SPEC
  subscription: string | null; // SPEC
  metadata: Record<string, string>; // SPEC
  created: number; // SPEC (Unix seconds)
};

export type WireSubscription = {
  id: string; // SPEC (^sub_)
  status: string; // SPEC field, ASSUMED values (the list filter's: active, trialing, past_due, canceled, …)
  customer: string; // SPEC
  current_period_start: number; // SPEC
  current_period_end: number; // SPEC
  cancel_at_period_end: boolean; // SPEC
  cancel_at: number | null; // SPEC
  canceled_at: number | null; // SPEC
  trial_end: number | null; // SPEC
  currency: string | null; // SPEC
  amount: number | null; // SPEC
  interval: 'day' | 'week' | 'month' | 'year' | null; // SPEC
  interval_count: number | null; // SPEC
  items: { price_id: string; product_id: string; quantity: number }[]; // SPEC
  metadata: Record<string, string>; // SPEC
  created: number; // SPEC
};

export type WireWebhookEndpoint = {
  id: string; // SPEC (no pattern); the "we_" prefix is ASSUMED
  url: string; // SPEC
  events: string[]; // SPEC
  isActive: boolean; // SPEC
  consecutiveFailures: number; // SPEC
};

const creditsMetadata = { purpose: 'ai_credits', order_id: FIXTURE_IDS.order };
const planMetadata = { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan };
const adMetadata = { purpose: 'ad_deposit', ad_payment_id: FIXTURE_IDS.adPayment };
const checkoutUrl = (id: string) => `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/${id}`;

function session(fields: Partial<WireCheckoutSession> & Pick<WireCheckoutSession, 'id'>): WireCheckoutSession {
  return {
    url: null,
    status: 'complete',
    payment_status: 'paid',
    amount_total: 1999,
    currency: 'usd',
    customer: null,
    subscription: null,
    metadata: { ...creditsMetadata },
    created: FAKE_NOW,
    ...fields,
  };
}

function subscription(fields: Partial<WireSubscription> & Pick<WireSubscription, 'id'>): WireSubscription {
  return {
    status: 'active',
    customer: FIXTURE_IDS.customer,
    current_period_start: 1793016000,
    current_period_end: 1795608000,
    cancel_at_period_end: false,
    cancel_at: null,
    canceled_at: null,
    trial_end: null,
    currency: 'usd',
    amount: 1500,
    interval: 'month',
    interval_count: 1,
    items: [{ price_id: FIXTURE_IDS.price, product_id: FIXTURE_IDS.product, quantity: 1 }],
    metadata: { ...planMetadata },
    created: 1790424000,
    ...fields,
  };
}

export const REST_FIXTURES = Object.freeze({
  sessionOpen: session({ id: FIXTURE_IDS.session, url: checkoutUrl(FIXTURE_IDS.session), status: 'open', payment_status: 'unpaid' }),
  sessionPaid: session({ id: FIXTURE_IDS.session }),
  sessionExpired: session({ id: FIXTURE_IDS.session, status: 'expired', payment_status: 'unpaid' }),
  /** Complete but not paid: a delayed payment method. Nothing may be credited here. */
  sessionAsyncPending: session({ id: FIXTURE_IDS.session, status: 'complete', payment_status: 'unpaid' }),
  subscriptionSessionOpen: session({
    id: FIXTURE_IDS.subscriptionSession,
    url: checkoutUrl(FIXTURE_IDS.subscriptionSession),
    status: 'open',
    payment_status: 'unpaid',
    amount_total: 1500,
    metadata: { ...planMetadata },
  }),
  subscriptionSessionComplete: session({
    id: FIXTURE_IDS.subscriptionSession,
    amount_total: 1500,
    customer: FIXTURE_IDS.customer,
    subscription: FIXTURE_IDS.subscription,
    metadata: { ...planMetadata },
  }),
  /** Nothing to pay now. ASSUMED values (Stripe's): the inline form may never produce this. */
  subscriptionSessionTrial: session({
    id: FIXTURE_IDS.trialSession,
    payment_status: 'no_payment_required',
    amount_total: 0,
    customer: FIXTURE_IDS.customer,
    subscription: FIXTURE_IDS.pastDueSubscription,
    metadata: { ...planMetadata },
  }),
  adSessionPaid: session({ id: FIXTURE_IDS.adSession, amount_total: 5000, metadata: { ...adMetadata } }),
  subscriptionActive: subscription({ id: FIXTURE_IDS.subscription }),
  subscriptionPastDue: subscription({ id: FIXTURE_IDS.pastDueSubscription, status: 'past_due', current_period_start: 1793275200, current_period_end: 1795867200 }),
  subscriptionCanceled: subscription({
    id: FIXTURE_IDS.canceledSubscription,
    status: 'canceled',
    current_period_start: 1789992000,
    current_period_end: 1792584000,
    canceled_at: 1792584000,
    created: 1787400000,
  }),
  /** The result of cancelling with the default at_period_end: still active, ending at the period's end. ASSUMED Stripe semantics. */
  subscriptionCancelScheduled: subscription({
    id: FIXTURE_IDS.cancelScheduledSubscription,
    cancel_at_period_end: true,
    cancel_at: 1795608000,
    canceled_at: 1793444400,
  }),
});

export const ERROR_FIXTURES = Object.freeze({
  validation: { success: false, error: { code: 'validation_error', message: 'Name is required' }, request_id: '550e8400-e29b-41d4-a716-446655440000' }, // DOC
  unauthorized: { success: false, error: { code: 'unauthorized', message: 'Missing or invalid API key' }, request_id: '84b18492-006b-4c96-9d18-766855c69e9a' }, // DOC code, ASSUMED message
  sessionNotFound: { success: false, error: { code: 'session_not_found', message: 'Checkout session does not exist' }, request_id: '004d21e2-a3e7-46a1-840a-a13f5d7c3b76' },
  // 403 and 409 have NO documented code: these are obviously made-up ones, so a test proves the status decides.
  forbidden: { success: false, error: { code: 'unlisted_code_for_403', message: 'Merchant restricted or processing limit exceeded' }, request_id: 'f153596f-2e05-446a-a8e5-c271bbed6505' },
  conflict: { success: false, error: { code: 'unlisted_code_for_409', message: 'Conflicting idempotency key, account not ready, or reconciliation required' }, request_id: 'f390b94a-a308-46eb-b58d-1719f7a1cdf3' },
  rateLimited: { success: false, error: { code: 'rate_limit_exceeded', message: 'Too many requests' }, request_id: '7ae7eb21-6327-4588-9bf5-f23c97d30c8a' }, // DOC code, ASSUMED message
  upstream: { success: false, error: { code: 'stripe_error', message: 'Stripe API returned an error' }, request_id: '34b233f8-fadf-482a-8e97-3358342e3cf9' },
  internal: { success: false, error: { code: 'internal_error', message: 'Unexpected server error' }, request_id: '25a1a724-3e79-474d-9652-5fe8f91ee347' },
});

// ---------------------------------------------------------------------------------------------
// Webhook events: one resource per type, in both candidate shapes
// ---------------------------------------------------------------------------------------------

export interface WireEvent {
  id: string;
  type: HandyPayEventType;
  created: number;
  data: Record<string, unknown>;
}

/** Candidate A: the resource under `data.object` (Stripe's style). Candidate B: `data` IS the resource. */
export type EventShape = 'object' | 'flat';

const paymentIntentFailed = {
  id: FIXTURE_IDS.paymentIntent,
  status: 'requires_payment_method',
  amount: 1999,
  currency: 'usd',
  livemode: false,
  metadata: { order_id: FIXTURE_IDS.order },
  last_payment_error: { code: 'card_declined', decline_code: 'insufficient_funds', message: 'Your card has insufficient funds.' },
};

const subscriptionResource = (fields: Partial<WireSubscription> & Pick<WireSubscription, 'id'>) => ({ ...subscription(fields) });

export type WireDispute = {
  id: string; // SPEC (^dp_)
  status: string; // SPEC field, ASSUMED values (needs_response, under_review, won, lost, …)
  reason: string; // SPEC
  amount_cents: number; // SPEC
  currency: string; // SPEC
  evidence_due_by: number | null; // SPEC
  has_evidence: boolean; // SPEC
  submission_count: number; // SPEC
  payment_intent: string | null; // SPEC: the only REST link from a dispute to the payment
  charge: string | null; // SPEC
  evidence: Record<string, unknown>; // SPEC
  created: number; // SPEC
};

export const DISPUTE_FIXTURE: WireDispute = {
  id: FIXTURE_IDS.dispute,
  status: 'needs_response',
  reason: 'fraudulent',
  amount_cents: 5000,
  currency: 'usd',
  evidence_due_by: 1794052800,
  has_evidence: false,
  submission_count: 0,
  payment_intent: FIXTURE_IDS.adPaymentIntent,
  charge: FIXTURE_IDS.charge,
  evidence: {},
  created: 1793448000,
};

const EVENT_SEEDS: Record<HandyPayEventType, { id: string; created: number; resource: Record<string, unknown> }> = {
  'checkout.session.completed': {
    id: 'evt_ZkJDz1ciSvISQtoxYNIg6zSi',
    created: 1793448000,
    resource: { ...session({ id: FIXTURE_IDS.session }), payment_intent: FIXTURE_IDS.paymentIntent }, // payment_intent: ASSUMED[stripe-style]
  },
  'checkout.session.expired': {
    id: 'evt_q3YpHk2yHhH81xGcKFzlbNU1',
    created: 1793448060,
    resource: session({ id: FIXTURE_IDS.session, status: 'expired', payment_status: 'unpaid' }),
  },
  'checkout.session.async_payment_succeeded': {
    id: 'evt_7W1RArhaV8J6g8Tu63uBFzdu',
    created: 1793448120,
    resource: { ...session({ id: FIXTURE_IDS.adSession, amount_total: 5000, metadata: { ...adMetadata } }), payment_intent: FIXTURE_IDS.adPaymentIntent },
  },
  'checkout.session.async_payment_failed': {
    id: 'evt_a4ctgaRUKNA9IZC0Oc98QCKQ',
    created: 1793448180,
    resource: session({ id: FIXTURE_IDS.adSession, payment_status: 'unpaid', amount_total: 5000, metadata: { ...adMetadata } }),
  },
  'payment_intent.payment_failed': { id: 'evt_DFjb3ADOt4NYewgNjbpqP7Jn', created: 1793448240, resource: paymentIntentFailed },
  // The contract has no fixture for this type: ASSUMED, the failed intent's fields with a succeeded status.
  'payment_intent.succeeded': {
    id: 'evt_PaymentIntentSucceeded01',
    created: 1793448210,
    resource: { ...paymentIntentFailed, status: 'succeeded', last_payment_error: null },
  },
  'customer.subscription.created': { id: 'evt_ofA8eiSZ5hvuIAZKmVvsTbED', created: 1793448300, resource: subscriptionResource({ id: FIXTURE_IDS.subscription }) },
  'customer.subscription.updated': {
    id: 'evt_FTjfT76UCp1STFA5YRai2B2W',
    created: 1793448360,
    resource: subscriptionResource({ id: FIXTURE_IDS.cancelScheduledSubscription, cancel_at_period_end: true, cancel_at: 1795608000, canceled_at: 1793444400 }),
  },
  'customer.subscription.deleted': {
    id: 'evt_0m9rtqko8bsu0OslHx03xaGt',
    created: 1793448420,
    resource: subscriptionResource({ id: FIXTURE_IDS.canceledSubscription, status: 'canceled', current_period_start: 1789992000, current_period_end: 1792584000, canceled_at: 1792584000, created: 1787400000 }),
  },
  // Not in the contract's fixtures either: ASSUMED, a trialing subscription whose trial is about to end.
  'customer.subscription.trial_will_end': {
    id: 'evt_TrialWillEnd000000001',
    created: 1793448390,
    resource: subscriptionResource({ id: FIXTURE_IDS.subscription, status: 'trialing', trial_end: 1793707200 }),
  },
  // invoice.*: no Invoice schema exists in the OpenAPI — every field is ASSUMED[stripe-style].
  'invoice.paid': {
    id: 'evt_GANlL0sNMobOjXzBOoPZAiqE',
    created: 1793448480,
    resource: {
      id: 'in_j0c4lIVc26YwR6e8msvWQF1S',
      customer: FIXTURE_IDS.customer,
      subscription: FIXTURE_IDS.subscription,
      status: 'paid',
      billing_reason: 'subscription_cycle',
      amount_due: 1500,
      amount_paid: 1500,
      currency: 'usd',
      period_start: 1793016000,
      period_end: 1795608000,
      attempt_count: 1,
      metadata: {},
    },
  },
  'invoice.payment_failed': {
    id: 'evt_q4tzcNMCKjVNsoUYeSyKrqG1',
    created: 1793448540,
    resource: {
      id: 'in_RXsgdr4ktaAQTWZH1zHcRE6P',
      customer: FIXTURE_IDS.customer,
      subscription: FIXTURE_IDS.pastDueSubscription,
      status: 'open',
      billing_reason: 'subscription_cycle',
      amount_due: 1500,
      amount_paid: 0,
      currency: 'usd',
      period_start: 1793275200,
      period_end: 1795867200,
      attempt_count: 1,
      next_payment_attempt: 1793707200,
      metadata: {},
    },
  },
  'charge.refunded': {
    id: 'evt_3wD88Cb4khP4a8NJWM05b1J6',
    created: 1793448600,
    resource: {
      id: FIXTURE_IDS.charge,
      payment_intent: FIXTURE_IDS.adPaymentIntent,
      amount: 5000,
      amount_refunded: 2500,
      currency: 'usd',
      refunded: false,
      status: 'succeeded',
      metadata: {},
      created: 1793275200,
    },
  },
  'charge.dispute.created': { id: 'evt_A7YATeZcHineliZ4ZS4scojx', created: 1793448660, resource: DISPUTE_FIXTURE },
  'charge.dispute.closed': {
    id: 'evt_4cRCkJLngIaGO4P3hT5AqI0o',
    created: 1793448720,
    resource: { ...DISPUTE_FIXTURE, status: 'lost', evidence_due_by: 1793188800, has_evidence: true, submission_count: 1, evidence: { product_description: 'HIMMIH Ads prepaid balance' }, created: 1791720000 },
  },
};

/** The event of `type` with its resource in the chosen shape. A fresh copy every time, safe to mutate. */
export function eventFixture(type: HandyPayEventType, shape: EventShape = 'object'): WireEvent {
  const seed = EVENT_SEEDS[type];
  const resource = structuredClone(seed.resource);
  return { id: seed.id, type, created: seed.created, data: shape === 'object' ? { object: resource } : resource };
}

/** A completed checkout in the "Stripe passthrough" variant: extra `object`, `mode` and `client_reference_id` keys that must be tolerated, never required. */
export function passthroughCompletedEvent(): WireEvent {
  const seed = EVENT_SEEDS['checkout.session.completed'];
  const resource = { ...structuredClone(seed.resource), object: 'checkout.session', mode: 'payment', client_reference_id: FIXTURE_IDS.user }; // all ASSUMED[stripe-style]
  return { id: 'evt_CZGz1oc76ZNs0KOGsZ1TNF9j', type: 'checkout.session.completed', created: 1793448900, data: { object: resource } };
}

// ---------------------------------------------------------------------------------------------
// Signing a delivery
// ---------------------------------------------------------------------------------------------

async function hmacHex(secret: string, bytes: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes));
  return Array.from(mac, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface SignedDelivery {
  /** The exact bytes to POST. */
  readonly body: Uint8Array;
  /** The value of the X-HandyPay-Signature header. */
  readonly header: string;
}

/**
 * A webhook delivery as HandyPay would send it: the body's bytes and `sha256=` + hex of their HMAC.
 * An object is serialised compactly; a string is sent as its UTF-8 bytes; bytes are sent as given.
 */
export async function signedDelivery(body: string | Uint8Array | object, secret: string = TEST_WEBHOOK_SECRET): Promise<SignedDelivery> {
  const bytes = body instanceof Uint8Array ? body : new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body));
  return { body: bytes, header: `sha256=${await hmacHex(secret, bytes)}` };
}

export function signedEvent(type: HandyPayEventType, shape: EventShape = 'object', secret: string = TEST_WEBHOOK_SECRET): Promise<SignedDelivery> {
  return signedDelivery(eventFixture(type, shape), secret);
}

// ---------------------------------------------------------------------------------------------
// A request budget that counts
// ---------------------------------------------------------------------------------------------

/** Grants the first `allowed` requests and refuses the rest; `taken` lists the kind of every request it was asked about. */
export function countingBudget(allowed: number = Number.POSITIVE_INFINITY): RequestBudget & { readonly taken: readonly RequestKind[] } {
  const taken: RequestKind[] = [];
  return {
    taken,
    take: async (kind: RequestKind) => {
      taken.push(kind);
      return taken.length <= allowed;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The fake
// ---------------------------------------------------------------------------------------------

export type FakeFault =
  /** An HTTP error. `body` says what comes with it: the JSON envelope (default), a gateway's HTML page, or nothing. */
  | { readonly type: 'http'; readonly status: number; readonly code?: string; readonly retryAfter?: string; readonly body?: 'envelope' | 'html' | 'empty' }
  | { readonly type: 'network_error' }
  /** The answer never comes; only the caller's timeout ends the call. */
  | { readonly type: 'slow' }
  | { readonly type: 'malformed_json' }
  | { readonly type: 'wrong_envelope' }
  /** An answer bigger than the client may read: declared in Content-Length, or streamed without one. */
  | { readonly type: 'oversized'; readonly how: 'content_length' | 'streamed' }
  | { readonly type: 'redirect' }
  /** A created session whose URL is on a host the allowlist does not trust. */
  | { readonly type: 'untrusted_url' };

export interface FaultOptions {
  /** Only requests to this operation ("createPaymentSession", …). Default: any. */
  readonly endpoint?: string;
  /** How many requests it applies to. Default 1. */
  readonly times?: number;
}

export interface RecordedRequest {
  readonly operation: string;
  readonly method: string;
  readonly url: string;
  /** Header names lower-cased. */
  readonly headers: Readonly<Record<string, string>>;
  readonly bodyText: string | undefined;
  /** `bodyText` parsed as JSON, when it was. */
  readonly body: unknown;
  readonly signal: AbortSignal;
  readonly redirect: string;
}

/** How GET /subscriptions continues (hazard H8): `starting_after` the last id with `has_more`, or the hosted `next_page` token sent back as `page`. */
export type ListPaging = 'cursor' | 'token';

export interface FakeHandyPay {
  readonly fetch: HandyPayFetch;
  readonly requests: readonly RecordedRequest[];
  session(id: string): WireCheckoutSession | undefined;
  intent(id: string): { id: string; status: string; amount: number; currency: string; metadata: Record<string, string> } | undefined;
  subscription(id: string): WireSubscription | undefined;
  /** The customer pays: unpaid becomes paid, the session completes, and a subscription session mints its customer and subscription. */
  pay(sessionId: string): void;
  /** Marks an embedded PaymentIntent succeeded (GET will no longer return secrets). */
  payIntent(paymentIntentId: string): void;
  expire(sessionId: string): void;
  updateSubscription(id: string, changes: Partial<WireSubscription>): void;
  /** Adds a subscription that no checkout made, after the ones already there (the list is in insertion order). */
  addSubscription(wire: WireSubscription): void;
  /** A dispute the fake can be asked about (GET /disputes/{id}); an unknown id is a 404. */
  addDispute(wire: WireDispute): void;
  setWebhookEndpoints(endpoints: readonly WireWebhookEndpoint[]): void;
  failNext(fault: FakeFault, options?: FaultOptions): void;
  /**
   * How many 64 KiB pieces of an oversized answer were actually pulled by the reader. A stream is
   * primed with its first piece when it is created, so a reader that never touched the body still
   * sees 1: "refused from the header" is 1 or less, "read up to the cap" is about 17.
   */
  readonly oversizedChunksPulled: () => number;
}

interface SessionRecord {
  wire: WireCheckoutSession;
  terms: { amountCents: number; interval: 'day' | 'week' | 'month' | 'year'; intervalCount: number; quantity: number } | null;
  paymentIntent: string | null;
  refunded: number;
}

class Rejection {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly message: string,
  ) {}
}

const invalid = (message: string) => new Rejection(400, 'validation_error', message); // DOC: code and status; ASSUMED: message text

const DEFAULT_CODES: Record<number, string> = {
  400: 'validation_error',
  401: 'unauthorized',
  403: 'unlisted_code_for_403',
  404: 'session_not_found',
  409: 'unlisted_code_for_409',
  413: 'payload_too_large',
  429: 'rate_limit_exceeded',
  500: 'internal_error',
  502: 'stripe_error',
};

const PERIOD_SECONDS = { day: 86_400, week: 604_800, month: 2_592_000, year: 31_536_000 } as const;
const CHUNK_BYTES = 64 * 1024;

const ROUTES: readonly { method: 'GET' | 'POST'; pattern: RegExp; operation: string }[] = [
  { method: 'POST', pattern: /\/payment-sessions$/, operation: 'createPaymentSession' },
  { method: 'GET', pattern: /\/payment-sessions\/([^/]+)$/, operation: 'getPaymentSession' },
  { method: 'POST', pattern: /\/payment-intents$/, operation: 'createPaymentIntent' },
  { method: 'GET', pattern: /\/payment-intents\/([^/]+)$/, operation: 'getPaymentIntent' },
  { method: 'POST', pattern: /\/subscription-sessions$/, operation: 'createSubscriptionSession' },
  { method: 'GET', pattern: /\/subscriptions$/, operation: 'listSubscriptions' },
  { method: 'GET', pattern: /\/subscriptions\/([^/]+)$/, operation: 'getSubscription' },
  { method: 'POST', pattern: /\/subscriptions\/([^/]+)\/cancel$/, operation: 'cancelSubscription' },
  { method: 'POST', pattern: /\/subscriptions\/([^/]+)\/resume$/, operation: 'resumeSubscription' },
  { method: 'GET', pattern: /\/disputes\/([^/]+)$/, operation: 'getDispute' },
  { method: 'POST', pattern: /\/refunds$/, operation: 'createRefund' },
  { method: 'GET', pattern: /\/webhook-endpoints$/, operation: 'listWebhookEndpoints' },
];

const LIST_STATUSES = ['active', 'trialing', 'past_due', 'unpaid', 'canceled', 'incomplete', 'incomplete_expired', 'paused', 'all'];

export function createFakeHandyPay(options: { apiKey?: string; listPaging?: ListPaging } = {}): FakeHandyPay {
  const apiKey = options.apiKey ?? TEST_API_KEY;
  const listPaging = options.listPaging ?? 'cursor';
  type WirePaymentIntent = {
    id: string;
    status: string;
    amount: number;
    currency: string;
    metadata: Record<string, string>;
    client_secret: string | null;
    publishable_key: string | null;
    stripe_account: string | null;
  };

  const sessions = new Map<string, SessionRecord>();
  const intents = new Map<string, WirePaymentIntent>();
  const subscriptions = new Map<string, WireSubscription>();
  const disputes = new Map<string, WireDispute>();
  const requests: RecordedRequest[] = [];
  const faults: { fault: FakeFault; endpoint: string | undefined; remaining: number }[] = [];
  let endpoints: WireWebhookEndpoint[] = [
    {
      id: 'we_FAKE00000001', // ASSUMED id
      url: 'https://app.example.com/api/webhooks/handypay',
      events: ['checkout.session.completed', 'customer.subscription.updated', 'payment_intent.succeeded'],
      isActive: true,
      consecutiveFailures: 0,
    },
  ];
  let counter = 0;
  let oversizedPulled = 0;

  const nextId = (prefix: string) => {
    counter += 1;
    return `${prefix}_FAKE${String(counter).padStart(8, '0')}`; // ASSUMED shape of every id
  };
  const requestId = () => `00000000-0000-4000-8000-${String(counter + requests.length).padStart(12, '0')}`;

  const jsonResponse = (status: number, payload: unknown, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json', ...extra } });
  const success = (data: unknown) => jsonResponse(200, { success: true, data, request_id: requestId() });
  const failure = (status: number, code: string, message: string, extra: Record<string, string> = {}) =>
    jsonResponse(status, { success: false, error: { code, message }, request_id: requestId() }, extra);

  // --- the operations -----------------------------------------------------------------------

  function checkUrls(body: Record<string, unknown>): void {
    for (const field of ['success_url', 'cancel_url']) {
      const value = body[field];
      if (typeof value !== 'string' || !/^https:\/\//.test(value)) throw new Rejection(400, 'invalid_url', `Invalid ${field}`); // SPEC: pattern ^https://; DOC: invalid_url
    }
  }

  function checkMetadata(value: unknown): Record<string, string> {
    if (value === undefined) return {};
    if (!isRecord(value) || Object.keys(value).length > 50) throw invalid('metadata must be an object of at most 50 strings'); // SPEC: maxProperties 50
    const metadata: Record<string, string> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry !== 'string') throw invalid('metadata values must be strings'); // SPEC
      metadata[key] = entry;
    }
    return metadata;
  }

  const isAmount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 99_999_999; // SPEC
  const isCurrency = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z]{3}$/.test(value); // SPEC
  const isQuantity = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 1000; // SPEC

  function openSession(wire: Omit<WireCheckoutSession, 'id' | 'url' | 'created'>, terms: SessionRecord['terms']): WireCheckoutSession {
    const id = nextId('cs_test');
    const created: WireCheckoutSession = { id, url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/${id}`, created: FAKE_NOW, ...wire };
    sessions.set(id, { wire: created, terms, paymentIntent: null, refunded: 0 });
    return created;
  }

  function createPaymentIntent(body: Record<string, unknown>): WirePaymentIntent {
    if (!isAmount(body.amount) || !isCurrency(body.currency)) throw invalid('Provide amount and currency'); // SPEC
    if (body.pass_fees_to_customer !== undefined && typeof body.pass_fees_to_customer !== 'boolean') throw invalid('pass_fees_to_customer must be a boolean');
    const metadata = checkMetadata(body.metadata);
    const id = nextId('pi');
    const created: WirePaymentIntent = {
      id,
      status: 'requires_payment_method',
      amount: body.amount,
      currency: body.currency.toLowerCase(),
      metadata,
      client_secret: `${id}_secret_FAKEclientsecret0001`,
      publishable_key: 'pk_test_FAKEPUBLISHABLEKEY0001',
      stripe_account: 'acct_FAKECONNECT0001',
    };
    intents.set(id, created);
    return created;
  }

  function createPaymentSession(body: Record<string, unknown>): WireCheckoutSession {
    const items = body.line_items;
    if (!Array.isArray(items) || items.length === 0) throw invalid('line_items must contain at least one item'); // SPEC: minItems 1
    let total = 0;
    let currency = '';
    for (const item of items) {
      if (!isRecord(item) || !isQuantity(item.quantity)) throw invalid('Invalid line item'); // SPEC
      if (!isAmount(item.amount) || !isCurrency(item.currency) || typeof item.name !== 'string' || item.name.length === 0) {
        throw invalid('Provide amount, currency and name'); // DOC: amount + currency + name together (price_id form is not simulated)
      }
      total += item.amount * item.quantity;
      currency = item.currency.toLowerCase();
    }
    checkUrls(body);
    if (body.pass_fees_to_customer !== undefined && typeof body.pass_fees_to_customer !== 'boolean') throw invalid('pass_fees_to_customer must be a boolean'); // SPEC
    const metadata = checkMetadata(body.metadata);
    return openSession({ status: 'open', payment_status: 'unpaid', amount_total: total, currency, customer: null, subscription: null, metadata }, null);
  }

  function createSubscriptionSession(body: Record<string, unknown>): WireCheckoutSession {
    checkUrls(body);
    if (body.price_id !== undefined) throw invalid('The catalogue (price_id) form is not simulated by this fake');
    const interval = body.interval;
    if (!isAmount(body.amount_cents) || !isCurrency(body.currency) || (interval !== 'day' && interval !== 'week' && interval !== 'month' && interval !== 'year')) {
      throw invalid('Provide amount_cents, currency and interval'); // SPEC: the inline form
    }
    const intervalCount = body.interval_count ?? 1;
    const quantity = body.quantity ?? 1;
    if (typeof intervalCount !== 'number' || !Number.isInteger(intervalCount) || intervalCount < 1 || intervalCount > 52) throw invalid('Invalid interval_count'); // SPEC
    if (!isQuantity(quantity)) throw invalid('Invalid quantity'); // SPEC
    const metadata = checkMetadata(body.metadata);
    return openSession(
      { status: 'open', payment_status: 'unpaid', amount_total: body.amount_cents * quantity, currency: body.currency.toLowerCase(), customer: null, subscription: null, metadata },
      { amountCents: body.amount_cents, interval, intervalCount, quantity },
    );
  }

  function requireSubscription(id: string): WireSubscription {
    const found = subscriptions.get(id);
    if (!found) throw new Rejection(404, 'subscription_not_found', 'Subscription does not exist'); // DOC
    return found;
  }

  /** SPEC query: status (default active), limit 1 to 100 (default 10), starting_after or page. The oldest first. */
  function listSubscriptions(query: URLSearchParams): Record<string, unknown> {
    const status = query.get('status') ?? 'active';
    if (!LIST_STATUSES.includes(status)) throw invalid('Invalid status'); // SPEC: enum
    const limit = query.has('limit') ? Number(query.get('limit')) : 10;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw invalid('Invalid limit'); // SPEC: 1 to 100
    const matching = [...subscriptions.values()].filter((found) => status === 'all' || found.status === status);
    let start = 0;
    const after = query.get('starting_after');
    const page = query.get('page');
    if (after !== null) start = matching.findIndex((found) => found.id === after) + 1;
    if (page !== null) {
      if (!/^tok_\d+$/.test(page)) throw invalid('Invalid page'); // ASSUMED token shape
      start = Number(page.slice(4));
    }
    const items = matching.slice(start, start + limit);
    const more = start + limit < matching.length;
    if (listPaging === 'token') return { data: items, has_more: more, ...(more ? { next_page: `tok_${start + limit}` } : {}) };
    return { data: items, has_more: more };
  }

  function cancelSubscription(id: string, body: unknown): WireSubscription {
    if (!isRecord(body)) throw invalid('A JSON body is required'); // SPEC: requestBody required
    if (body.at_period_end !== undefined && typeof body.at_period_end !== 'boolean') throw invalid('at_period_end must be a boolean');
    const found = requireSubscription(id);
    const updated: WireSubscription =
      body.at_period_end === false
        ? { ...found, status: 'canceled', canceled_at: FAKE_NOW }
        : { ...found, cancel_at_period_end: true, cancel_at: found.current_period_end, canceled_at: FAKE_NOW }; // ASSUMED Stripe semantics
    subscriptions.set(id, updated);
    return updated;
  }

  function resumeSubscription(id: string): WireSubscription {
    const found = requireSubscription(id);
    if (found.status === 'canceled') throw invalid('The subscription has ended'); // ASSUMED: the vendor documents no code for this
    const updated: WireSubscription = { ...found, cancel_at_period_end: false, cancel_at: null, canceled_at: null };
    subscriptions.set(id, updated);
    return updated;
  }

  function createRefund(body: Record<string, unknown>): unknown {
    const hasSession = body.session_id !== undefined;
    const hasIntent = body.payment_intent !== undefined;
    if (hasSession === hasIntent) throw invalid('Provide exactly one of session_id and payment_intent'); // SPEC: oneOf
    const foundSession = [...sessions.values()].find((record) => (hasSession ? record.wire.id === body.session_id : record.paymentIntent === body.payment_intent));
    const foundIntent = hasIntent ? intents.get(String(body.payment_intent)) : undefined;
    if (foundSession) {
      if (foundSession.wire.payment_status !== 'paid') throw new Rejection(404, 'payment_not_found', 'Payment is missing or is not owned by this merchant'); // DOC
      const total = foundSession.wire.amount_total ?? 0;
      if (foundSession.refunded >= total) throw new Rejection(400, 'already_refunded', 'The payment is already fully refunded'); // DOC
      const amount = body.amount === undefined ? total - foundSession.refunded : body.amount;
      if (!isAmount(amount)) throw invalid('Invalid amount'); // SPEC: minimum 1
      if (amount > total - foundSession.refunded) throw new Rejection(400, 'refund_amount_too_large', 'Amount exceeds the remaining refundable balance'); // DOC
      foundSession.refunded += amount;
      return { id: nextId('re'), status: 'succeeded', amount_cents: amount, currency: foundSession.wire.currency ?? 'usd' };
    }
    if (foundIntent && foundIntent.status === 'succeeded') {
      const amount = body.amount === undefined ? foundIntent.amount : body.amount;
      if (!isAmount(amount)) throw invalid('Invalid amount');
      return { id: nextId('re'), status: 'succeeded', amount_cents: amount, currency: foundIntent.currency };
    }
    throw new Rejection(404, 'payment_not_found', 'Payment is missing or is not owned by this merchant'); // DOC
  }

  // --- routing ------------------------------------------------------------------------------

  /** The `data` of the answer to one operation, or a Rejection. */
  function handle(operation: string, id: string | undefined, bodyJson: unknown, query: URLSearchParams): unknown {
    const body = isRecord(bodyJson) ? bodyJson : {};
    switch (operation) {
      case 'listSubscriptions':
        return listSubscriptions(query);
      case 'createPaymentSession':
        return createPaymentSession(body);
      case 'getPaymentSession': {
        const found = sessions.get(id ?? '');
        if (!found) throw new Rejection(404, 'session_not_found', 'Checkout session does not exist'); // DOC
        return found.wire;
      }
      case 'createPaymentIntent':
        return createPaymentIntent(body);
      case 'getPaymentIntent': {
        const found = intents.get(id ?? '');
        if (!found) throw new Rejection(404, 'payment_intent_not_found', 'PaymentIntent does not exist'); // ASSUMED
        // GET never returns the client secret (HandyPay Embedded Payments docs).
        return { ...found, client_secret: null, publishable_key: null, stripe_account: null };
      }
      case 'createSubscriptionSession':
        return createSubscriptionSession(body);
      case 'getSubscription':
        return requireSubscription(id ?? '');
      case 'cancelSubscription':
        return cancelSubscription(id ?? '', bodyJson);
      case 'resumeSubscription':
        return resumeSubscription(id ?? '');
      case 'getDispute': {
        const found = disputes.get(id ?? '');
        if (!found) throw new Rejection(404, 'dispute_not_found', 'Dispute does not exist'); // ASSUMED code: the vendor documents none for disputes
        return found;
      }
      case 'createRefund':
        return createRefund(body);
      default:
        return endpoints; // listWebhookEndpoints: SPEC — a bare array, the secret never listed
    }
  }

  function faultResponse(fault: FakeFault, init: HandyPayRequestInit): Response | Promise<Response> | null {
    switch (fault.type) {
      case 'http': {
        const extra: Record<string, string> = fault.retryAfter === undefined ? {} : { 'Retry-After': fault.retryAfter };
        if (fault.body === 'html') return new Response('<html><head><title>Gateway error</title></head><body>upstream failed</body></html>', { status: fault.status, headers: { 'Content-Type': 'text/html; charset=UTF-8', ...extra } });
        if (fault.body === 'empty') return new Response(null, { status: fault.status, headers: extra });
        return failure(fault.status, fault.code ?? DEFAULT_CODES[fault.status] ?? 'internal_error', 'Fault injected by the test', extra);
      }
      case 'network_error':
        return Promise.reject(new TypeError('fetch failed'));
      case 'slow':
        return new Promise<Response>((_resolve, reject) => {
          if (init.signal.aborted) reject(init.signal.reason);
          init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
        });
      case 'malformed_json':
        return new Response('{"success":tru', { status: 200, headers: { 'Content-Type': 'application/json' } });
      case 'wrong_envelope':
        return jsonResponse(200, { ok: true, result: {} });
      case 'redirect':
        return new Response(null, { status: 302, headers: { Location: 'https://redirect.evil.example/' } });
      case 'oversized': {
        // Both variants hand over a REAL body of 64 pieces (4 MiB) that counts the pieces pulled out of it, so a
        // test can tell a reader that refused from the header alone (nothing pulled) from one that read until it hit the cap.
        const pieces = 64;
        const body = new ReadableStream<Uint8Array>({
          pull(controller) {
            oversizedPulled += 1;
            controller.enqueue(new Uint8Array(CHUNK_BYTES).fill(0x20));
            if (oversizedPulled >= pieces) controller.close();
          },
        });
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (fault.how === 'content_length') headers['Content-Length'] = String(pieces * CHUNK_BYTES);
        return new Response(body, { status: 200, headers });
      }
      case 'untrusted_url':
        return null; // handled after the operation ran
    }
  }

  const fetchImpl: HandyPayFetch = async (url, init) => {
    const { pathname: path, searchParams } = new URL(url);
    const route = ROUTES.map((candidate) => ({ candidate, match: candidate.pattern.exec(path) })).find(({ candidate, match }) => match !== null && candidate.method === init.method);
    const operation = route?.candidate.operation ?? 'unknown';
    const headers = Object.fromEntries(Object.entries(init.headers).map(([name, value]): [string, string] => [name.toLowerCase(), value]));
    let bodyJson: unknown;
    try {
      bodyJson = init.body === undefined ? undefined : JSON.parse(init.body);
    } catch {
      bodyJson = undefined;
    }
    requests.push({ operation, method: init.method, url, headers, bodyText: init.body, body: bodyJson, signal: init.signal, redirect: init.redirect });

    const queued = faults.find((entry) => entry.remaining > 0 && (entry.endpoint === undefined || entry.endpoint === operation));
    if (queued) queued.remaining -= 1;
    if (queued && queued.fault.type !== 'untrusted_url') {
      const injected = faultResponse(queued.fault, init);
      if (injected) return injected;
    }

    if (headers.authorization !== `Bearer ${apiKey}`) return failure(401, 'unauthorized', 'Missing or invalid API key'); // DOC
    if (!route) return failure(404, 'endpoint_not_found', 'Unknown API endpoint'); // DOC
    try {
      const data = handle(operation, route.match?.[1], bodyJson, searchParams);
      if (queued?.fault.type === 'untrusted_url' && isRecord(data) && typeof data.id === 'string') {
        return success({ ...data, url: `${UNTRUSTED_CHECKOUT_ORIGIN}/c/pay/${data.id}` });
      }
      return success(data);
    } catch (error) {
      if (error instanceof Rejection) return failure(error.status, error.code, error.message);
      throw error;
    }
  };

  // --- what a test may do to it -------------------------------------------------------------

  function requireSession(id: string): SessionRecord {
    const found = sessions.get(id);
    if (!found) throw new Error(`The fake knows no session ${id}`);
    return found;
  }

  return {
    fetch: fetchImpl,
    requests,
    session: (id) => sessions.get(id)?.wire,
    intent: (id) => intents.get(id),
    subscription: (id) => subscriptions.get(id),
    payIntent(paymentIntentId: string) {
      const found = intents.get(paymentIntentId);
      if (!found) throw new Error(`The fake knows no payment intent ${paymentIntentId}`);
      intents.set(paymentIntentId, { ...found, status: 'succeeded', client_secret: null, publishable_key: null, stripe_account: null });
    },
    pay(sessionId) {
      const record = requireSession(sessionId);
      record.paymentIntent = nextId('pi');
      record.wire = { ...record.wire, url: null, status: 'complete', payment_status: 'paid' };
      if (record.terms) {
        const customer = nextId('cus');
        const id = nextId('sub');
        const { amountCents, interval, intervalCount, quantity } = record.terms;
        subscriptions.set(id, {
          id,
          status: 'active',
          customer,
          current_period_start: FAKE_NOW,
          current_period_end: FAKE_NOW + PERIOD_SECONDS[interval] * intervalCount,
          cancel_at_period_end: false,
          cancel_at: null,
          canceled_at: null,
          trial_end: null,
          currency: record.wire.currency,
          amount: amountCents * quantity,
          interval,
          interval_count: intervalCount,
          items: [{ price_id: nextId('price'), product_id: nextId('prod'), quantity }],
          metadata: { ...record.wire.metadata },
          created: FAKE_NOW,
        });
        record.wire = { ...record.wire, customer, subscription: id };
      }
    },
    expire(sessionId) {
      const record = requireSession(sessionId);
      record.wire = { ...record.wire, url: null, status: 'expired' };
    },
    updateSubscription(id, changes) {
      subscriptions.set(id, { ...requireSubscription(id), ...changes });
    },
    addSubscription(wire) {
      subscriptions.set(wire.id, wire);
    },
    addDispute(wire) {
      disputes.set(wire.id, wire);
    },
    setWebhookEndpoints(list) {
      endpoints = list.map((endpoint) => ({ ...endpoint }));
    },
    failNext(fault, faultOptions = {}) {
      faults.push({ fault, endpoint: faultOptions.endpoint, remaining: faultOptions.times ?? 1 });
    },
    oversizedChunksPulled: () => oversizedPulled,
  };
}
