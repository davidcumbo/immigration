/**
 * Video mentoring — the switch, the numbers and the secrets the feature reads (worker/mentoring/).
 *
 * One-to-one video between the owner of a business and the customer of an APPROVED booking,
 * through Cloudflare RealtimeKit, inside the app: no recording, no chat, no payment. Everything
 * the feature needs from the environment is read through this file and nowhere else, so "is it
 * on, and for whom" has exactly one implementation shared by the routes (api.ts), the cron
 * (provision.ts) and the token seal (seal.ts).
 *
 * The flag is born "off" and reads as off for anything but the exact words "pilot" and "on": a
 * typo must never open a video surface. "pilot" serves only the businesses named in
 * MENTORING_VIDEO_PILOT_BUSINESSES; everyone else gets the same 404 as "off". Even "on" is off
 * until every secret the provider needs exists (isConfigured): a half-configured Worker answers
 * 404, never a half-working call. The seal keys are checked for shape, not just presence — a
 * secret that is not 32 bytes of base64 would pass every gate and fail at the first seal, with a
 * lease held and a person waiting — and a malformed one is reported once per isolate by a short
 * code, never by its value.
 */

import { isSealKey } from './seal';

export interface MentoringEnv {
  /** "off" (default) | "pilot" (the businesses in MENTORING_VIDEO_PILOT_BUSINESSES) | "on". */
  MENTORING_VIDEO?: string;
  /** Comma-separated business_profiles ids served while "pilot". Blank means nobody. */
  MENTORING_VIDEO_PILOT_BUSINESSES?: string;
  /** Secret: an account-owned Cloudflare API token with ONLY the Realtime Admin permission. */
  REALTIMEKIT_API_TOKEN?: string;
  /** The RealtimeKit app the meetings are created under (dashboard: Realtime > RealtimeKit). */
  REALTIMEKIT_APP_ID?: string;
  /** The preset each role joins with; both are created in the dashboard (docs/runbooks/mentoring-video.md). */
  REALTIMEKIT_PRESET_MENTOR?: string;
  REALTIMEKIT_PRESET_CLIENT?: string;
  /** Secret: base64 of 32 random bytes — the AES-GCM key every participant token is sealed with before storage. */
  MENTORING_TOKEN_KEY?: string;
  /** Secret: the key before a rotation; tokens sealed with it still open until the sessions end. */
  MENTORING_TOKEN_KEY_PREVIOUS?: string;
  /** Sessions the cron provisions per five-minute tick (default 200: its whole share at the default budget). */
  MENTORING_PROVISION_BATCH?: string;
  /** Provider calls per five minutes for the whole platform, cron and joins together (default 900, at most 1 200). */
  MENTORING_API_BUDGET_PER_5MIN?: string;
  /**
   * Sessions the CRON materializes per UTC day (default 200). A bound on what the cron prepares
   * ahead, not on every session: a join inside its window still creates its own on demand.
   */
  MENTORING_DAILY_CAP?: string;
  CLOUDFLARE_ACCOUNT_ID: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  /** The service-role credential, used only through the allowlist in api.ts (mentoringServiceRpc). */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** The daily materialization counter lives here (worker/cache/keys.ts: mentoringMaterializedDay). */
  CACHE_KV?: KVNamespace;
}

export type MentoringMode = 'off' | 'pilot' | 'on';

export const MENTORING_DEFAULTS = Object.freeze({
  provisionBatch: 200,
  apiBudgetPer5Min: 900,
  dailyCap: 200,
});

/**
 * Nothing may be configured above the token's own global allowance: every RealtimeKit call also
 * counts towards the Cloudflare API's 1 200 per five minutes per token, which is the lower of the
 * two provider limits (RealtimeKit's own is 3 500) and the one a 429 would come from first.
 */
export const MENTORING_CEILINGS = Object.freeze({
  provisionBatch: 1_000,
  apiBudgetPer5Min: 1_200,
  dailyCap: 100_000,
});

export interface MentoringNumbers {
  provisionBatch: number;
  apiBudgetPer5Min: number;
  dailyCap: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True only for the exact words "pilot" and "on", case and padding aside. Anything else is off. */
export function mentoringMode(env: Pick<MentoringEnv, 'MENTORING_VIDEO'>): MentoringMode {
  const raw = (env.MENTORING_VIDEO ?? 'off').trim().toLowerCase();
  return raw === 'on' || raw === 'pilot' ? raw : 'off';
}

/** The pilot list, lower-cased; an entry that is not a uuid is dropped rather than matched loosely. */
export function pilotBusinessIds(env: Pick<MentoringEnv, 'MENTORING_VIDEO_PILOT_BUSINESSES'>): Set<string> {
  const ids = new Set<string>();
  for (const raw of (env.MENTORING_VIDEO_PILOT_BUSINESSES ?? '').split(',')) {
    const id = raw.trim().toLowerCase();
    if (UUID_RE.test(id)) ids.add(id);
  }
  return ids;
}

/** Short codes for the one line a misconfiguration earns; the values themselves never appear anywhere. */
export type MentoringConfigCode = 'seal_key_malformed' | 'seal_key_previous_malformed';

const reported = new Set<MentoringConfigCode>();

/** Test-only. */
export function resetConfigReportsForTests(): void {
  reported.clear();
}

/** The feature stays off, and the operator learns why once per isolate — by code, never by value. */
function misconfigured(code: MentoringConfigCode): false {
  if (!reported.has(code)) {
    reported.add(code);
    console.error(JSON.stringify({ msg: 'mentoring_config', code }));
  }
  return false;
}

/**
 * Everything a provider call and a token seal need. A missing piece turns the whole feature off
 * (404 on the routes, a no-op cron) rather than failing somewhere in the middle of a join — and so
 * does a seal key that is not 32 bytes of base64, current or previous: a rotation that pasted the
 * wrong thing must not open a surface that cannot hand out a single token.
 */
export function isConfigured(env: MentoringEnv): boolean {
  if (!(env.REALTIMEKIT_API_TOKEN && env.REALTIMEKIT_APP_ID && env.CLOUDFLARE_ACCOUNT_ID
    && env.MENTORING_TOKEN_KEY && env.REALTIMEKIT_PRESET_MENTOR && env.REALTIMEKIT_PRESET_CLIENT)) {
    return false;
  }
  if (!isSealKey(env.MENTORING_TOKEN_KEY)) return misconfigured('seal_key_malformed');
  // The previous key is optional; set, it has to be a key too, or a rotation's safety net is a hole.
  if (env.MENTORING_TOKEN_KEY_PREVIOUS && !isSealKey(env.MENTORING_TOKEN_KEY_PREVIOUS)) return misconfigured('seal_key_previous_malformed');
  return true;
}

/** The flag says pilot or on, AND the configuration is complete. */
export function mentoringEnabled(env: MentoringEnv): boolean {
  return mentoringMode(env) !== 'off' && isConfigured(env);
}

/**
 * Whether this business is served right now: everyone while "on", the pilot list while "pilot",
 * nobody while "off". While "pilot", a business id that is not a string (a missing field) is
 * never served.
 */
export function businessServed(env: Pick<MentoringEnv, 'MENTORING_VIDEO' | 'MENTORING_VIDEO_PILOT_BUSINESSES'>, businessId: unknown): boolean {
  const mode = mentoringMode(env);
  if (mode === 'on') return true;
  if (mode !== 'pilot') return false;
  return typeof businessId === 'string' && pilotBusinessIds(env).has(businessId.toLowerCase());
}

/** A positive integer from a var, or the default; never above the ceiling, never below 1. */
function boundedInt(raw: string | undefined, fallback: number, ceiling: number): number {
  const value = Number((raw ?? '').trim());
  if (!Number.isSafeInteger(value) || value < 1) return Math.min(fallback, ceiling);
  return Math.min(value, ceiling);
}

export function mentoringNumbers(env: Pick<MentoringEnv, 'MENTORING_PROVISION_BATCH' | 'MENTORING_API_BUDGET_PER_5MIN' | 'MENTORING_DAILY_CAP'>): MentoringNumbers {
  return {
    provisionBatch: boundedInt(env.MENTORING_PROVISION_BATCH, MENTORING_DEFAULTS.provisionBatch, MENTORING_CEILINGS.provisionBatch),
    apiBudgetPer5Min: boundedInt(env.MENTORING_API_BUDGET_PER_5MIN, MENTORING_DEFAULTS.apiBudgetPer5Min, MENTORING_CEILINGS.apiBudgetPer5Min),
    dailyCap: boundedInt(env.MENTORING_DAILY_CAP, MENTORING_DEFAULTS.dailyCap, MENTORING_CEILINGS.dailyCap),
  };
}
