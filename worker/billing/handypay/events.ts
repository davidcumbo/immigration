/**
 * HandyPay webhook events (worker/billing/handypay/): the envelope, and what can be read from it.
 *
 * The envelope is documented: `{ "id": "evt_…", "type": "…", "created": <unix seconds>, "data": {…} }`.
 * What is INSIDE `data` is not. The documentation shows `"data": { ... }`, none of its sample
 * handlers reads it, and its one hint is a sentence saying a failed PaymentIntent is identified "in
 * data.id". So three shapes are plausible and this file serves all three:
 *
 *   A  data.object is the resource (the Stripe event style),   e.g. { data: { object: { id: "cs_…" } } }
 *   B  data IS the resource (the sentence above),               e.g. { data: { id: "pi_…" } }
 *   C  data is a HandyPay summary of the resource,              e.g. { data: { session_id: "cs_…", payment_intent: "pi_…" } }
 *
 * A capture from a test-mode endpoint settles which one it is. Until then:
 *
 *   TRUST BOUNDARY. A verified event (see signature.ts) is a SIGNED TRIGGER and nothing more. It says
 *   "HandyPay says something happened to this checkout session / subscription / charge". Amounts,
 *   currencies, statuses and entitlements must come from an authenticated GET made with the id
 *   `subjectOf` returns (client.ts), compared with our own order row — never from this payload.
 *   An event is not proof of payment, and nothing in it may be credited.
 *
 * The event types are the 15 in the OpenAPI enum. The documentation's prose lists only 12: the three
 * extra ones (`invoice.paid`, `invoice.payment_failed`, `customer.subscription.trial_will_end`) are
 * registerable but unproven — nothing may depend on them arriving.
 */

import { isChargeId, isCheckoutSessionId, isDisputeId, isEventId, isPaymentIntentId, isSubscriptionId } from './ids';
import { isRecord, isUnixSeconds, own, readMetadata } from './untrusted';

export const HANDYPAY_EVENT_TYPES = [
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'checkout.session.completed',
  'checkout.session.expired',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
  'customer.subscription.trial_will_end',
  'charge.refunded',
  'charge.dispute.created',
  'charge.dispute.closed',
] as const;

export type HandyPayEventType = (typeof HANDYPAY_EVENT_TYPES)[number];

const EVENT_TYPES: ReadonlySet<string> = new Set<string>(HANDYPAY_EVENT_TYPES);

export function isHandyPayEventType(value: unknown): value is HandyPayEventType {
  return typeof value === 'string' && EVENT_TYPES.has(value);
}

/**
 * Event types the webhook endpoint must be registered for. Includes `payment_intent.*` so embedded
 * Payment Element checkouts settle without a Checkout Session. Leaves out
 * `customer.subscription.trial_will_end`, which no flow needs.
 */
export const REQUIRED_WEBHOOK_EVENTS: readonly HandyPayEventType[] = [
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'checkout.session.completed',
  'checkout.session.expired',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
  'charge.refunded',
  'charge.dispute.created',
  'charge.dispute.closed',
];

/**
 * Events without which hosted checkout / renewals never settle. Embedded PaymentIntent events are
 * in REQUIRED_WEBHOOK_EVENTS (health reports them missing until the endpoint is re-registered) but
 * are not core, so a not-yet-updated endpoint does not take card offline.
 */
export const CORE_WEBHOOK_EVENTS: readonly HandyPayEventType[] = ['checkout.session.completed', 'customer.subscription.updated'];

export interface HandyPayEvent {
  readonly id: string;
  readonly type: HandyPayEventType;
  /** Unix seconds. A tiebreaker for ordering at most: HandyPay documents no delivery order. */
  readonly created: number;
  /** The resource, in whichever of the shapes above HandyPay sends. Read it only through `subjectOf`. */
  readonly data: Readonly<Record<string, unknown>>;
}

/**
 * Either the event (`ok: true`, the four envelope fields right beside it), or why the body is not
 * one. `unknown_type` is its own case because it is not garbage: the envelope is well formed and
 * authenticated, only the type is one this code does not know (HandyPay added an event). It carries
 * what the caller needs to claim the id, answer 2xx — a non-2xx counts towards the endpoint's
 * silent deactivation after 10 failures — store the body and raise an alert; `id` and `created` are
 * validated like the event's own, and `type` is a label that is safe to log: the type itself when
 * it is a short lower-case token, otherwise "malformed".
 */
export type HandyPayEventParse =
  | ({ readonly ok: true } & HandyPayEvent)
  | { readonly ok: false; readonly reason: 'unknown_type'; readonly id: string; readonly created: number; readonly type: string }
  | { readonly ok: false; readonly reason: 'not_json' | 'not_object' | 'bad_id' | 'bad_created' | 'bad_data' };

const TYPE_LABEL = /^[a-z0-9_.]{1,80}$/;

/**
 * Parses a delivery body whose signature has ALREADY been verified, and the caller has already
 * bounded in size. Checks run in this order and the first failure is the reason: JSON, an object,
 * the event id, `created`, the type, and last the shape of `data` — a type this code does not know
 * is reported as such before anyone asks whether its `data` looks right. Never throws.
 */
export function parseHandyPayEvent(raw: string | Uint8Array): HandyPayEventParse {
  let parsed: unknown;
  try {
    const text = typeof raw === 'string' ? raw : new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw);
    parsed = JSON.parse(text);
  } catch {
    // Not JSON, not UTF-8, or nested so deeply the parser gave up.
    return { ok: false, reason: 'not_json' };
  }
  if (!isRecord(parsed)) return { ok: false, reason: 'not_object' };

  const id = own(parsed, 'id');
  if (!isEventId(id)) return { ok: false, reason: 'bad_id' };
  const created = own(parsed, 'created');
  if (!isUnixSeconds(created)) return { ok: false, reason: 'bad_created' };
  const type = own(parsed, 'type');
  if (!isHandyPayEventType(type)) {
    return { ok: false, reason: 'unknown_type', id, created, type: typeof type === 'string' && TYPE_LABEL.test(type) ? type : 'malformed' };
  }
  const data = own(parsed, 'data');
  if (!isRecord(data)) return { ok: false, reason: 'bad_data' };

  return { ok: true, id, type, created, data };
}

const DEFAULT_MAX_AGE_SECONDS = 14 * 86_400;
const DEFAULT_MAX_FUTURE_SECONDS = 600;

/**
 * Whether a delivery's `created` is recent enough to act on. The signature covers the body but has no
 * timestamp of its own, so a captured delivery can be replayed forever; the signed `created` is the only
 * evidence of age there is. Old by more than `maxAgeSeconds`, or ahead of our clock by more than
 * `maxFutureSeconds`, is not fresh (both limits inclusive), and anything that is not a finite number is not.
 */
export function isFreshEvent(createdSeconds: number, nowMs: number, maxAgeSeconds: number = DEFAULT_MAX_AGE_SECONDS, maxFutureSeconds: number = DEFAULT_MAX_FUTURE_SECONDS): boolean {
  if (![createdSeconds, nowMs, maxAgeSeconds, maxFutureSeconds].every(Number.isFinite)) return false;
  const ageSeconds = nowMs / 1000 - createdSeconds;
  return ageSeconds <= maxAgeSeconds && ageSeconds >= -maxFutureSeconds;
}

/** Which HandyPay objects an event is about. Each id is validated (ids.ts) and null when absent or invalid. */
export interface EventSubject {
  readonly sessionId: string | null;
  readonly subscriptionId: string | null;
  readonly paymentIntentId: string | null;
  readonly disputeId: string | null;
  readonly chargeId: string | null;
  /** The sanitised map of untrusted.ts (strings only, bounded, no prototype keys); `{}` when absent. */
  readonly metadata: Readonly<Record<string, string>>;
}

type IdPredicate = (value: unknown) => value is string;

function pickId(resource: Readonly<Record<string, unknown>>, isKind: IdPredicate, fields: readonly string[]): string | null {
  const ownId = own(resource, 'id');
  if (isKind(ownId)) return ownId;
  for (const field of fields) {
    const candidate = own(resource, field);
    if (isKind(candidate)) return candidate;
  }
  return null;
}

/**
 * The objects an event names, read defensively for shapes A, B and C (see the top of this file).
 *
 * For each id it looks, in order, at the resource's own `id` when its prefix says it is that kind
 * (a `cs_` id is the session, a `sub_` id the subscription, …), then at the fields one object
 * uses to name another — `subscription`, `payment_intent`, `charge` and `dispute` as an invoice, a
 * charge or a dispute carries them — and at the `_id` spelling a summary object would use. The
 * resource is `data.object` when that is a plain object, otherwise `data` itself: a flat
 * Stripe-style resource has `data.object === "checkout.session"`, a STRING, which is not a wrapper.
 *
 * Only own properties are read, so nothing can arrive through a prototype. The result is where to
 * LOOK (which session to GET, which order a metadata key points at), not what to believe.
 */
export function subjectOf(event: Pick<HandyPayEvent, 'data'>): EventSubject {
  const wrapped = own(event.data, 'object');
  const resource = isRecord(wrapped) ? wrapped : event.data;
  return {
    sessionId: pickId(resource, isCheckoutSessionId, ['session_id', 'checkout_session_id']),
    subscriptionId: pickId(resource, isSubscriptionId, ['subscription', 'subscription_id']),
    paymentIntentId: pickId(resource, isPaymentIntentId, ['payment_intent', 'payment_intent_id']),
    disputeId: pickId(resource, isDisputeId, ['dispute', 'dispute_id']),
    chargeId: pickId(resource, isChargeId, ['charge', 'charge_id']),
    metadata: readMetadata(own(resource, 'metadata')),
  };
}
