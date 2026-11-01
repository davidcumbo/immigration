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
  /** The current webhook secret first, then the previous one while a rotation is in flight. Never empty. */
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

/** The shortest webhook secret that counts: a one-character secret pasted by accident is "not set", not a secret. */
const MIN_WEBHOOK_SECRET_LENGTH = 16;

function webhookSecret(value: unknown): string | null {
  const secret = trimmedSecret(value);
  return secret !== null && secret.length >= MIN_WEBHOOK_SECRET_LENGTH ? secret : null;
}

/**
 * The secrets a delivery may be signed with: the current one, then the previous one while a rotation
 * is in flight, each trimmed and at least MIN_WEBHOOK_SECRET_LENGTH long, listed once. It does NOT
 * look at the API key: a validly signed delivery must still verify and be recorded after the key was
 * removed or rotated. Empty means the webhook is not configured.
 */
export function resolveWebhookSecrets(env: HandyPayEnv): readonly string[] {
  const secrets: string[] = [];
  for (const secret of [webhookSecret(env.HIMMIH_PAY_WEBHOOK_SECRET), webhookSecret(env.HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS)]) {
    if (secret !== null && !secrets.includes(secret)) secrets.push(secret);
  }
  return Object.freeze(secrets);
}

/**
 * The configuration, or null when the card flows must stay off: the key is missing or malformed, or
 * the CURRENT webhook secret is not set (a secret of only whitespace is not set). The previous secret
 * does not count on its own: it exists only beside the current one, for the weeks of a rotation, and
 * without the current one the endpoint HandyPay delivers to now could never be verified.
 */
export function resolveHandyPayConfig(env: HandyPayEnv): HandyPayConfig | null {
  const apiKey = trimmedSecret(env.HIMMIH_PAY);
  if (apiKey === null || !isHandyPayApiKey(apiKey)) return null;

  // The previous secret alone is not "configured": only a current one means the endpoint in use can be verified.
  if (webhookSecret(env.HIMMIH_PAY_WEBHOOK_SECRET) === null) return null;

  return Object.freeze({ apiKey, mode: modeOf(apiKey), webhookSecrets: resolveWebhookSecrets(env) });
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
