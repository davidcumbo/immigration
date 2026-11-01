/**
 * The webhook's fallback when the database cannot take a claim (worker/billing/payments/).
 *
 * A verified delivery is acknowledged only after it is durable. When the database is down for a moment
 * the delivery is parked here instead — in KV, under `pay-spill:` — answered 200, and drained into the
 * database by the sweeper's first step, which needs no HandyPay request. Only when KV fails too does the
 * webhook answer 503 and let HandyPay deliver again.
 *
 * What is parked is PII-FREE and body-FREE on purpose: the event's id, type, mode, `created`, the SHA-256
 * of the body and the ids of the objects it names — nothing else. The body can hold an e-mail address and
 * a name, and processing never needs it: the event is only a signed pointer (events.ts), and the truth is
 * fetched from HandyPay with the ids. So `spillEvent` builds the stored record field by field and drops
 * anything that is not exactly that, whatever the caller handed it; a subject value that is not shaped
 * like an id (an address, a sentence) is dropped, not stored.
 */

import { isEventId } from '../handypay/ids';
import { isRecord, own } from '../handypay/untrusted';
import type { KvLike, PaymentsEnv } from './env';
import { PaymentRpcError, paymentsServiceRpc } from './service';

export const SPILL_PREFIX = 'pay-spill:';
export const SPILL_TTL_SECONDS = 14 * 24 * 3600;

export interface SpillRecord {
  readonly event_id: string;
  readonly type: string;
  readonly livemode: boolean | null;
  readonly created: number;
  readonly sha256: string;
  readonly subject: Readonly<Record<string, string>>;
}

/** An authentic body that could not be parsed is claimed under `hash_` and the start of its hash (webhook.ts); it can be parked too. */
const SYNTHETIC_EVENT_ID = /^hash_[0-9a-f]{40}$/;
const EVENT_TYPE = /^[a-z0-9_.]{1,80}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const SUBJECT_KEY = /^[A-Za-z0-9_]{1,40}$/;
/** An identifier of ours or the vendor's: one token, no '@', no space, no dot. */
const SUBJECT_VALUE = /^[A-Za-z0-9_-]{1,200}$/;
const MAX_SUBJECT_ENTRIES = 12;

function isSpillEventId(value: unknown): value is string {
  return isEventId(value) || (typeof value === 'string' && SYNTHETIC_EVENT_ID.test(value));
}

/** Only the id-shaped entries of a subject survive, at most MAX_SUBJECT_ENTRIES of them. */
function cleanSubject(subject: unknown): Record<string, string> {
  const kept: Record<string, string> = {};
  if (!isRecord(subject)) return kept;
  for (const [key, value] of Object.entries(subject)) {
    if (Object.keys(kept).length >= MAX_SUBJECT_ENTRIES) break;
    if (SUBJECT_KEY.test(key) && typeof value === 'string' && SUBJECT_VALUE.test(value)) kept[key] = value;
  }
  return kept;
}

/** A record as it arrives, from a caller or out of KV: nothing in it is believed until `cleanRecord` has looked. */
type Candidate = { readonly [Field in keyof SpillRecord]: unknown };

/** The record to store, built field by field, or null when it is not exactly a record (no usable id, a wrong type, a malformed hash). */
function cleanRecord(candidate: Candidate): SpillRecord | null {
  const { event_id: eventId, type, livemode, created, sha256, subject } = candidate;
  if (!isSpillEventId(eventId) || typeof type !== 'string' || !EVENT_TYPE.test(type)) return null;
  if (livemode !== null && typeof livemode !== 'boolean') return null;
  if (typeof created !== 'number' || !Number.isSafeInteger(created) || created < 0) return null;
  if (typeof sha256 !== 'string' || !SHA256_HEX.test(sha256)) return null;
  return { event_id: eventId, type, livemode, created, sha256, subject: cleanSubject(subject) };
}

/** Reads a stored record back with the same strictness. */
function parseRecord(text: string | null): SpillRecord | null {
  if (text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  return cleanRecord({
    event_id: own(parsed, 'event_id'),
    type: own(parsed, 'type'),
    livemode: own(parsed, 'livemode'),
    created: own(parsed, 'created'),
    sha256: own(parsed, 'sha256'),
    subject: own(parsed, 'subject'),
  });
}

/** Parks one event. False when KV is absent, the record is unusable or KV failed: the caller then answers 503. */
export async function spillEvent(kv: KvLike | undefined, record: SpillRecord): Promise<boolean> {
  if (kv === undefined) return false;
  const clean = cleanRecord(record);
  if (clean === null) return false;
  try {
    await kv.put(`${SPILL_PREFIX}${clean.event_id}`, JSON.stringify(clean), { expirationTtl: SPILL_TTL_SECONDS });
    return true;
  } catch {
    return false;
  }
}

function claimArguments(record: SpillRecord, subject: Readonly<Record<string, string>>): Record<string, unknown> {
  return {
    p_event_id: record.event_id,
    p_type: record.type,
    p_livemode: record.livemode,
    p_provider_created: record.created,
    p_body_sha256: record.sha256,
    p_shape: null,
    p_subject: subject,
    p_status: 'received',
    p_outcome: null,
  };
}

/** Claims one parked record: its subject first; once more without it when the database refuses the input for good. */
async function claimParked(env: PaymentsEnv, record: SpillRecord): Promise<'claimed' | 'dropped' | 'later'> {
  const subjects: readonly Readonly<Record<string, string>>[] = Object.keys(record.subject).length > 0 ? [record.subject, {}] : [{}];
  for (const subject of subjects) {
    try {
      await paymentsServiceRpc(env, 'payment_event_claim', claimArguments(record, subject));
      return 'claimed';
    } catch (error) {
      if (!(error instanceof PaymentRpcError) || !error.deterministic) return 'later';
    }
  }
  console.error(JSON.stringify({ msg: 'payment_alert', code: 'event_unclaimable' }));
  return 'dropped';
}

/**
 * Moves up to `limit` parked records into the database, each one claimed and then deleted. A record that
 * cannot be read is deleted (nothing can fix it); one the database cannot take right now stays for the next
 * tick; one it refuses for good is deleted after an alert. Returns how many were claimed (a duplicate counts).
 */
export async function drainSpill(env: PaymentsEnv, limit: number): Promise<number> {
  const kv = env.CACHE_KV;
  if (kv === undefined || !Number.isInteger(limit) || limit < 1) return 0;
  let names: string[];
  try {
    names = (await kv.list({ prefix: SPILL_PREFIX, limit })).keys.map((key) => key.name);
  } catch {
    return 0;
  }
  let claimed = 0;
  for (const name of names.slice(0, limit)) {
    let outcome: 'claimed' | 'dropped' | 'later';
    try {
      const record = parseRecord(await kv.get(name));
      outcome = record === null ? 'dropped' : await claimParked(env, record);
    } catch {
      outcome = 'later';
    }
    if (outcome === 'later') continue;
    if (outcome === 'claimed') claimed += 1;
    try {
      await kv.delete(name);
    } catch {
      // The key expires by itself; a claim is idempotent, so draining it twice only counts a duplicate.
    }
  }
  return claimed;
}
