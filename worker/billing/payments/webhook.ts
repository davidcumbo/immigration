/**
 * The HandyPay webhook (worker/billing/payments/): `POST /api/credits/webhook`.
 *
 * The door is public and the only credential is an HMAC over the exact bytes of the body, so the order of
 * the steps IS the defence, and every step is a test:
 *
 *   1. no signing secret configured -> 404, the route does not exist yet;
 *   2. the header's SHAPE and the declared length are checked BEFORE the body is read, and the body is read
 *      BOUNDED, as BYTES (never `request.text()`: a byte-order mark or invalid UTF-8 would change what is
 *      verified). No HMAC is computed for anything that is not shaped like a signature;
 *   3. the signature is verified over those bytes, and only then is anything parsed;
 *   4. an authentic body that is unknown, unusable or stale is CLAIMED as `ignored` (the id deduplicates a
 *      replay) and answered 2xx: a non-2xx counts towards the endpoint's silent deactivation after ten
 *      failures, and a retry cannot fix any of these;
 *   5. a usable event is claimed durably BEFORE it is acknowledged. A claim the database cannot take for the
 *      moment is parked PII-free in KV (spill.ts) and still answered 200; only when nothing is durable is the
 *      answer 503, the one 5xx this handler can produce;
 *   6. the work runs after the answer, under a lease (process.ts), so HandyPay's ten-second clock never waits
 *      for HandyPay's own API.
 *
 * Logging is payload-free: event types and status words, never a body, a signature, a secret or an id the
 * provider chose.
 */

import { sha256Hex } from '../../ai/documentReview';
import { resolveHandyPayConfig, resolveWebhookSecrets } from '../handypay/config';
import { isFreshEvent, parseHandyPayEvent, subjectOf, type EventSubject, type HandyPayEvent } from '../handypay/events';
import { HANDYPAY_SIGNATURE_HEADER, verifyHandyPaySignature } from '../handypay/signature';
import { isRecord } from '../handypay/untrusted';
import type { PaymentsDeps, PaymentsEnv } from './env';
import { isUuid, processClaimedEvent } from './process';
import { PaymentRpcError, paymentsServiceRpc } from './service';
import { shapeFingerprint } from './shape';
import { spillEvent } from './spill';

/** A legitimate event above the cap would count against the endpoint, so the cap is generous: an event is a pointer, a few KiB at most. */
export const HANDYPAY_WEBHOOK_MAX_BODY_BYTES = 256 * 1024;

/** `X-HandyPay-Signature: sha256=<64 hex>`, checked before the body is read and before any HMAC exists. */
const SIGNATURE_SHAPE = /^sha256=[0-9a-fA-F]{64}$/;
/**
 * The database gets its own, shorter deadline for the claim. HandyPay waits ten seconds for the answer and counts a
 * timeout as a failed delivery (ten in a row deactivate the endpoint), so a database that hangs must be given up on
 * well before that: the KV spill still has to be written and the 200 sent inside the clock. One attempt waits at most
 * CLAIM_TIMEOUT_MS; both attempts together (the second runs only after a refusal) at most CLAIM_TOTAL_MS.
 */
export const CLAIM_TIMEOUT_MS = 4_000;
export const CLAIM_TOTAL_MS = 6_000;
/** A second attempt with less than this left would only time out: the delivery is parked instead. */
const CLAIM_MIN_USEFUL_MS = 1_000;
/** What HandyPay is told to wait before it delivers again, when nothing about the event is durable. */
const RETRY_AFTER_SECONDS = 30;
/** An authentic body with no usable id is filed under its own hash, so a replay of it still deduplicates. */
const SYNTHETIC_ID_HEX_CHARS = 40;
const UNUSABLE_TYPE = 'malformed';

/** The fields every claim carries, whatever the delivery turned out to be. */
interface ClaimFields {
  readonly eventId: string;
  readonly type: string;
  readonly livemode: boolean | null;
  readonly created: number | null;
  readonly sha256: string;
  readonly subject: Readonly<Record<string, string>>;
  readonly shape: readonly string[] | null;
}

interface Ignored {
  readonly status: 'ignored';
  readonly reason: string;
}
interface Received {
  readonly status: 'received';
}

type ClaimOutcome =
  | { readonly kind: 'claimed' }
  | { readonly kind: 'duplicate'; readonly bodyChanged: boolean }
  /** The database refused the input for good (SQLSTATE class 22 or 23, or PT400): a retry changes nothing. */
  | { readonly kind: 'refused' }
  /** The database could not answer, or answered something this Worker cannot read. */
  | { readonly kind: 'unavailable' };

function reject(deps: PaymentsDeps, status: 400 | 401 | 413, error: string, reason: string): Response {
  console.error(JSON.stringify({ msg: 'payment_webhook_rejected', reason }));
  return deps.json({ error }, status);
}

function alert(code: string, extra: Readonly<Record<string, string>> = {}): void {
  console.error(JSON.stringify({ msg: 'payment_alert', code, ...extra }));
}

/** The ids the claim stores, snake_case, from what an event names. Only id-shaped values; the order id only when it is a uuid. */
function claimSubject(subject: EventSubject): Record<string, string> {
  const ids: Record<string, string | null> = {
    session_id: subject.sessionId,
    subscription_id: subject.subscriptionId,
    payment_intent_id: subject.paymentIntentId,
    dispute_id: subject.disputeId,
    charge_id: subject.chargeId,
    order_id: Object.hasOwn(subject.metadata, 'order_id') && isUuid(subject.metadata.order_id) ? subject.metadata.order_id : null,
  };
  const kept: Record<string, string> = {};
  for (const [key, value] of Object.entries(ids)) {
    if (value !== null) kept[key] = value;
  }
  return kept;
}

async function claim(
  env: PaymentsEnv,
  fields: ClaimFields,
  disposition: Received | Ignored,
  withOptionalFields: boolean,
  timeoutMs: number,
): Promise<ClaimOutcome> {
  let answer: unknown;
  try {
    answer = await paymentsServiceRpc(env, 'payment_event_claim', {
      p_event_id: fields.eventId,
      p_type: fields.type,
      p_livemode: fields.livemode,
      p_provider_created: fields.created,
      p_body_sha256: fields.sha256,
      // The shape and the subject are optional columns: the second attempt of a refused claim sends neither.
      p_shape: withOptionalFields ? fields.shape : null,
      p_subject: withOptionalFields ? fields.subject : {},
      p_status: disposition.status,
      p_outcome: disposition.status === 'ignored' ? { reason: disposition.reason } : null,
    }, undefined, timeoutMs);
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return error.kind === 'refused' ? { kind: 'refused' } : { kind: 'unavailable' };
  }
  if (!isRecord(answer) || typeof answer.claimed !== 'boolean') return { kind: 'unavailable' };
  return answer.claimed ? { kind: 'claimed' } : { kind: 'duplicate', bodyChanged: answer.body_changed === true };
}

/**
 * A claim that must survive its optional fields: refused for good, it is tried once more without the shape and
 * the subject, which can never be the reason an authentic delivery is lost.
 */
async function claimWithFallback(env: PaymentsEnv, fields: ClaimFields, disposition: Received | Ignored): Promise<ClaimOutcome> {
  const started = performance.now();
  const first = await claim(env, fields, disposition, true, CLAIM_TIMEOUT_MS);
  if (first.kind !== 'refused') return first;
  const left = Math.min(CLAIM_TIMEOUT_MS, CLAIM_TOTAL_MS - (performance.now() - started));
  return left < CLAIM_MIN_USEFUL_MS ? { kind: 'unavailable' } : claim(env, fields, disposition, false, left);
}

// ---------------------------------------------------------------------------------------------
// Authentic but unusable: unknown type, malformed, stale
// ---------------------------------------------------------------------------------------------

type UnusableKind = 'unknown_type' | 'malformed' | 'stale';

/**
 * Files an authentic delivery nobody can act on as `ignored` and answers 200 whatever the database says: there
 * is nothing to lose (no work depends on it) and a non-2xx would only count against the endpoint.
 */
async function acknowledgeUnusable(env: PaymentsEnv, deps: PaymentsDeps, fields: ClaimFields, kind: UnusableKind, reason: string): Promise<Response> {
  const outcome = await claimWithFallback(env, fields, { status: 'ignored', reason });
  if (outcome.kind === 'unavailable' || outcome.kind === 'refused') alert('event_unclaimable');
  return deps.json({ received: true, ignored: kind });
}

// ---------------------------------------------------------------------------------------------
// The handler
// ---------------------------------------------------------------------------------------------

/** Reads the body as bytes within the cap. The reply is the refusal; bytes mean the body is in hand. */
async function readBody(request: Request, deps: PaymentsDeps): Promise<Uint8Array | Response> {
  const declared = request.headers.get('Content-Length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > HANDYPAY_WEBHOOK_MAX_BODY_BYTES) {
    return reject(deps, 413, 'Request body too large.', 'too_large');
  }
  try {
    return await deps.readBoundedBody(request, HANDYPAY_WEBHOOK_MAX_BODY_BYTES);
  } catch (error) {
    return error instanceof RangeError ? reject(deps, 413, 'Request body too large.', 'too_large') : reject(deps, 400, 'Invalid request body.', 'unreadable');
  }
}

/** The mode the API key is in, or null when there is no usable key: never defaulted to live. */
function keyLivemode(env: PaymentsEnv): boolean | null {
  const config = resolveHandyPayConfig(env);
  return config === null ? null : config.mode === 'live';
}

function shapeOf(raw: Uint8Array): readonly string[] | null {
  try {
    return shapeFingerprint(JSON.parse(new TextDecoder().decode(raw)));
  } catch {
    return null;
  }
}

/** Runs the claimed event after the answer. A crash is logged and the lease is left to run out, so the sweeper takes the event again. */
async function processAfterAck(env: PaymentsEnv, deps: PaymentsDeps, event: HandyPayEvent, subject: Readonly<Record<string, string>>, livemode: boolean | null): Promise<void> {
  try {
    await processClaimedEvent(env, deps, { eventId: event.id, type: event.type, subject, attempts: 0, livemode, created: event.created }, 'hook');
  } catch (error) {
    console.error(JSON.stringify({ msg: 'payment_event_process_crashed', type: event.type, error: error instanceof Error ? error.name : 'unknown' }));
    await finishDeferred(env, event.id);
  }
}

/** Best effort: frees the event for the sweeper without waiting for the lease. */
async function finishDeferred(env: PaymentsEnv, eventId: string): Promise<void> {
  try {
    await paymentsServiceRpc(env, 'payment_event_finish', { p_event_id: eventId, p_status: 'deferred', p_outcome: { reason: 'exception' }, p_retry_after_seconds: null });
  } catch {
    // The lease runs out by itself.
  }
}

export async function handleHandyPayWebhook(request: Request, env: PaymentsEnv, deps: PaymentsDeps): Promise<Response> {
  const secrets = resolveWebhookSecrets(env);
  if (secrets.length === 0) return deps.json({ error: 'Not found.' }, 404);

  // The shape of the header first: nothing else about this request is worth reading until it looks signed.
  const header = request.headers.get(HANDYPAY_SIGNATURE_HEADER);
  if (header === null || !SIGNATURE_SHAPE.test(header)) return reject(deps, 401, 'Invalid signature.', 'header');

  const body = await readBody(request, deps);
  if (body instanceof Response) return body;

  if (!(await verifyHandyPaySignature(body, header, secrets))) return reject(deps, 401, 'Invalid signature.', 'signature');

  // From here on the body is authentic: HandyPay sent these bytes once. It may still be old.
  const sha256 = await sha256Hex(body);
  const livemode = keyLivemode(env);
  const parsed = parseHandyPayEvent(body);
  if (!parsed.ok) {
    if (parsed.reason === 'unknown_type') {
      alert('unknown_event_type', { type: parsed.type });
      const fields: ClaimFields = { eventId: parsed.id, type: parsed.type, livemode, created: parsed.created, sha256, subject: {}, shape: null };
      return acknowledgeUnusable(env, deps, fields, 'unknown_type', 'unknown_type');
    }
    const fields: ClaimFields = { eventId: `hash_${sha256.slice(0, SYNTHETIC_ID_HEX_CHARS)}`, type: UNUSABLE_TYPE, livemode, created: null, sha256, subject: {}, shape: null };
    return acknowledgeUnusable(env, deps, fields, 'malformed', parsed.reason);
  }

  const subject = claimSubject(subjectOf(parsed));
  const fields: ClaimFields = { eventId: parsed.id, type: parsed.type, livemode, created: parsed.created, sha256, subject, shape: shapeOf(body) };
  if (!isFreshEvent(parsed.created, deps.now())) return acknowledgeUnusable(env, deps, fields, 'stale', 'stale');

  const outcome = await claimWithFallback(env, fields, { status: 'received' });
  switch (outcome.kind) {
    case 'duplicate':
      console.log(JSON.stringify({ msg: 'payment_event_duplicate', type: parsed.type }));
      if (outcome.bodyChanged) alert('event_body_changed', { type: parsed.type });
      return deps.json({ received: true, duplicate: true });
    case 'refused':
      // Refused for good, with and without the optional fields: a retry would only count against the endpoint.
      alert('event_unclaimable', { type: parsed.type });
      return deps.json({ received: true, ignored: 'unclaimable' });
    case 'unavailable': {
      const parked = await spillEvent(env.CACHE_KV, { event_id: parsed.id, type: parsed.type, livemode, created: parsed.created, sha256, subject });
      if (!parked) {
        console.error(JSON.stringify({ msg: 'payment_webhook_unclaimed', type: parsed.type }));
        return deps.json({ error: 'Temporary failure.' }, 503, { 'Retry-After': String(RETRY_AFTER_SECONDS) });
      }
      console.error(JSON.stringify({ msg: 'payment_event_spilled', type: parsed.type }));
      return deps.json({ received: true, spilled: true });
    }
    case 'claimed':
      console.log(JSON.stringify({ msg: 'payment_event_claimed', type: parsed.type }));
      deps.waitUntil(processAfterAck(env, deps, parsed, subject, livemode));
      return deps.json({ received: true });
  }
}
