/**
 * HandyPay — the secrets the card flows read, and who may use which key (worker/billing/handypay/).
 *
 * Everything a call to HandyPay needs from the environment is read through this file and nowhere
 * else, so "is card payment configured, and in which mode" has exactly one implementation. All three
 * values are Worker secrets (`wrangler secret put … --config wrangler.worker.jsonc`), never vars:
 *
 *   HIMMIH_PAY                         the API key, `hp_live_…` or `hp_test_…`
 *   HIMMIH_PAY_WEBHOOK_SECRET          the signing secret of the webhook endpoint registered with that key
 *   HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS optional: the secret before a rotation (HandyPay has no rotate
 *                                      call — a second endpoint is created, both secrets are accepted
 *                                      for a while, then the first endpoint is deleted)
 *
 * It fails CLOSED. A key of the wrong shape, or a key with no webhook secret to verify the answers
 * with, is "not configured": the feature is off, never half-working. A checkout that could be paid
 * but never confirmed is the worst state this integration can be in.
 */

export interface HandyPayEnv {
  HIMMIH_PAY?: string;
  HIMMIH_PAY_WEBHOOK_SECRET?: string;
  HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS?: string;
}

export type HandyPayMode = 'live' | 'test';

export interface HandyPayConfig {
  readonly apiKey: string;
  /** Read from the key's prefix and nowhere else. */
  readonly mode: HandyPayMode;
  /** The current webhook secret first, the previous one (while a rotation is in flight) second. At least one. */
  readonly webhookSecrets: readonly string[];
}

/**
 * The prefix names the mode; after it come at least eight characters of visible ASCII. The key goes
 * into an `Authorization` header, which cannot carry anything else — a key pasted with a quote, a
 * line break or a non-ASCII letter in it would fail at the first call, in the middle of a checkout,
 * so it fails here instead. The vendor documents the prefixes and no more (no length, no alphabet).
 */
const API_KEY = /^hp_(live|test)_[\x21-\x7e]{8,}$/;

/** Whether `value` has the shape of a HandyPay API key (already trimmed). */
export function isHandyPayApiKey(value: unknown): value is string {
  return typeof value === 'string' && API_KEY.test(value);
}

function modeOf(apiKey: string): HandyPayMode {
  return apiKey.startsWith('hp_live_') ? 'live' : 'test';
}

/** A secret as it was meant: surrounding whitespace (a pasted newline) removed, nothing else touched. */
function trimmedSecret(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const secret = value.trim();
  return secret.length > 0 ? secret : null;
}

/**
 * The configuration, or null when the card flows must stay off: the key is missing or malformed, or
 * no webhook secret is set (a webhook secret of only whitespace is not set).
 */
export function resolveHandyPayConfig(env: HandyPayEnv): HandyPayConfig | null {
  const apiKey = trimmedSecret(env.HIMMIH_PAY);
  if (apiKey === null || !isHandyPayApiKey(apiKey)) return null;

  const secrets = new Set<string>();
  for (const candidate of [env.HIMMIH_PAY_WEBHOOK_SECRET, env.HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS]) {
    const secret = trimmedSecret(candidate);
    if (secret !== null) secrets.add(secret);
  }
  if (secrets.size === 0) return null;

  return Object.freeze({ apiKey, mode: modeOf(apiKey), webhookSecrets: Object.freeze([...secrets]) });
}

/**
 * Who may check out with this configuration. A live key is for everyone. A test key is for a
 * platform admin ONLY: a test-mode checkout is paid with a card number printed in the documentation,
 * so it must never be able to grant a real entitlement — or sell a real Ads balance — to the public.
 *
 * Strictly `true`: the flag comes from a database function's answer, and anything that is not the
 * boolean true (a string, a number, a missing field) is "not an admin".
 */
export function canUseHandyPayMode(mode: HandyPayMode, isPlatformAdmin: boolean): boolean {
  return mode === 'live' || isPlatformAdmin === true;
}
