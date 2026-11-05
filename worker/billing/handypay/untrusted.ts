/**
 * Reading values out of JSON that came from outside (worker/billing/handypay/): an API response, a
 * webhook body. Everything here answers "what is really in this value?" without ever trusting its
 * shape, and without ever reading through the prototype chain.
 */

/** HandyPay's own cap is 50 keys per object; the key and value lengths are the ones we hold ourselves to (see requests.ts). */
export const METADATA_LIMITS = Object.freeze({ maxEntries: 50, maxKeyLength: 40, maxValueLength: 500 });

/**
 * Keys that mean something to JavaScript itself: every name an ordinary object already has
 * (`__proto__`, `constructor`, `toString`, `hasOwnProperty`, …) and `prototype`. `target[key] = value`
 * with "__proto__" REPLACES the target's prototype, and a later `Object.assign` or merge of a copy
 * would do the same to someone else's object; with "toString" or "hasOwnProperty" it SHADOWS a method
 * its next reader calls — `${map}` then throws and `map.hasOwnProperty(…)` is not a function. So they
 * are never kept, on the way in (events, responses) or on the way out (requests).
 */
export const UNSAFE_KEYS: ReadonlySet<string> = new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype']);

/** Largest Unix timestamp (seconds) a Date, an ISO-8601 string and a timestamptz all hold: 9999-12-31T23:59:59Z. */
const MAX_UNIX_SECONDS = 253_402_300_799;

/** A plain JSON object: not null, not an array, not a class instance. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** The property the object itself carries under `key` — never one inherited from a prototype. */
export function own(record: Readonly<Record<string, unknown>>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** A currency as the database stores it: three lower-case letters (`usd`). The one test, for every payment module. */
export function isCurrencyCode(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z]{3}$/.test(value);
}

/** A machine word the payment functions and the Worker exchange (a failure code, a reason, a token): lower-case letters, digits and underscore, 1 to 64. */
export function isMachineToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_]{1,64}$/.test(value);
}

/** A Unix timestamp in seconds: a positive integer a date can represent. Milliseconds fail on purpose. */
export function isUnixSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_UNIX_SECONDS;
}

/**
 * The string-to-string map under a `metadata` key, as far as it can be trusted: only own entries
 * whose value is a string, whose key is not one of UNSAFE_KEYS, and whose lengths are within
 * METADATA_LIMITS; the first 50 that qualify. Anything else is DROPPED rather than cut — a value
 * shortened to fit would still look like an id and be wrong. Never throws, and never returns
 * anything but a plain object.
 */
export function readMetadata(value: unknown): Record<string, string> {
  const metadata: Record<string, string> = {};
  if (!isRecord(value)) return metadata;
  let kept = 0;
  for (const key of Object.keys(value)) {
    if (kept === METADATA_LIMITS.maxEntries) break;
    const entry = value[key];
    if (typeof entry !== 'string' || UNSAFE_KEYS.has(key)) continue;
    if (key.length === 0 || key.length > METADATA_LIMITS.maxKeyLength || entry.length > METADATA_LIMITS.maxValueLength) continue;
    metadata[key] = entry;
    kept += 1;
  }
  return metadata;
}
