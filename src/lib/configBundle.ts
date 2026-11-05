/**
 * Client of GET /api/config/bundle?parts=… (worker/configBundle.ts): the app's configuration reads
 * through the Worker instead of direct browser → PostgREST calls, ONLY the parts asked for.
 *
 * Each fetcher asks for its own part and keeps its own direct RPC as the fallback, so the app never
 * depends on the route:
 *
 *   fetchRecConfig → 'rec'     fetchPathsConfig → 'paths'
 *   fetchShortsConfig → 'shorts'     fetchSupportContactId → 'support'
 *
 * Parts asked for in the same task — one render mounting several queries — go out as ONE request.
 * Nothing else is merged, and NO answer is held once its request settles: React Query's staleTime
 * stays the only freshness window on this side, exactly as it was with the direct RPCs, so this
 * module never makes a screen's configuration older than it was before.
 *
 *   200 + exactly the asked parts, each valid        used
 *   404 / 405 (switch off, route not configured)     null now, and the route rests ten minutes
 *   400 / 401 / 429 / 5xx / network / not JSON / wrong shape   null now, and the route rests a minute
 *   no session (a logged-out visitor)                null, without a request
 *
 * null always means "use your direct RPC". The answers are per viewer (rollout buckets, preferences,
 * owned pages, moderation role), so they live only in the promise of the request that fetched them.
 *
 * The Worker ships the route OFF (CONFIG_BUNDLE "off", 2026-10-10): through it a read costs the
 * database a session confirmation the direct read never made (docs/lembretes-de-carga.md §11). So
 * today every fetcher reads directly, after one 404 — answered before any Auth or database work —
 * per ten minutes per tab.
 */

import { supabase } from './supabase';
import type { RecConfig } from './recommendations/types';
import type { PathsConfig } from './paths/types';
import type { ShortsConfig } from './shortsConfig';
import { platformUrl } from './platform';

export const CONFIG_BUNDLE_ROUTE = '/api/config/bundle';
export const CONFIG_BUNDLE_OFF_RECHECK_MS = 10 * 60_000;
export const CONFIG_BUNDLE_FAILURE_PAUSE_MS = 60_000;

/** The parts, in the order the route answers them. */
export const CONFIG_PARTS = Object.freeze(['rec', 'paths', 'shorts', 'support'] as const);
export type ConfigPart = (typeof CONFIG_PARTS)[number];
export interface ConfigPartValues {
  rec: RecConfig;
  paths: PathsConfig;
  shorts: ShortsConfig;
  /** The support account's id; null when there is none (no admin yet). */
  support: string | null;
}
type Answers = Partial<{ [P in ConfigPart]: ConfigPartValues[P] }>;

export interface ConfigBundleTransport {
  fetch: typeof fetch;
  now: () => number;
  /** The signed-in account's access token, or null for a visitor. */
  session: () => Promise<{ token: string } | null>;
}

const defaultTransport: ConfigBundleTransport = {
  fetch: (input, init) => globalThis.fetch(input, init),
  now: () => Date.now(),
  session: async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { token } : null;
  },
};

interface Batch {
  transport: ConfigBundleTransport;
  parts: Set<ConfigPart>;
  answers: Promise<Answers | null>;
}

/** The batch still collecting parts in the current task; sent at the first microtask after it. */
let collecting: Batch | null = null;
/** After a failure the route rests, and every part goes direct until then. */
let restingUntil = 0;

/** Test-only. */
export function resetConfigBundle(): void {
  collecting = null;
  restingUntil = 0;
}

// ── Validation: the shapes the four RPCs return, checked positively ────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isBool = (value: unknown): value is boolean => typeof value === 'boolean';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isTextOrNull = (value: unknown) => value === null || typeof value === 'string';

function isRecConfig(value: unknown): value is RecConfig {
  return isRecord(value) && isBool(value.enabled) && isBool(value.learning) && isBool(value.homeFeedSessions)
    && (value.personalizationAllowed === undefined || isBool(value.personalizationAllowed))
    && (value.onboarded === undefined || isBool(value.onboarded))
    && isRecord(value.surfaces) && Object.values(value.surfaces).every(isBool);
}

function isPathsConfig(value: unknown): value is PathsConfig {
  return isRecord(value) && isBool(value.paths_enabled) && isBool(value.related_videos_enabled)
    && isBool(value.path_suggestions_enabled) && isBool(value.contextual_paths_enabled)
    && isCount(value.max_events_per_batch);
}

const LIMIT_KEYS = [
  'max_duration_seconds', 'max_source_bytes', 'max_width', 'max_height',
  'max_frame_rate', 'caption_max_chars', 'upload_ttl_seconds',
] as const;

function isShortsConfig(value: unknown): value is ShortsConfig {
  if (!isRecord(value)) return false;
  const limits = value.limits;
  return isBool(value.enabled) && isBool(value.publishing_enabled) && isBool(value.processing_enabled)
    && isBool(value.sponsored_enabled) && isBool(value.can_moderate)
    && isRecord(limits) && LIMIT_KEYS.every((key) => isCount(limits[key]))
    && Array.isArray(value.publishable_pages)
    && value.publishable_pages.every((page) => isRecord(page) && typeof page.id === 'string' && UUID_RE.test(page.id)
      && isTextOrNull(page.name) && isTextOrNull(page.logo_url) && isTextOrNull(page.category) && isBool(page.suspended));
}

const isSupportId = (value: unknown): value is string | null =>
  value === null || (typeof value === 'string' && UUID_RE.test(value));

/** The key each part has in the answer. */
const ANSWER_KEY: Readonly<Record<ConfigPart, string>> = Object.freeze({
  rec: 'rec', paths: 'paths', shorts: 'shorts', support: 'support_contact_id',
});
const VALIDATORS: Readonly<Record<ConfigPart, (value: unknown) => boolean>> = Object.freeze({
  rec: isRecConfig, paths: isPathsConfig, shorts: isShortsConfig, support: isSupportId,
});

/** Exactly `v` and the parts asked for, each one valid — or null. */
function parseAnswers(body: unknown, parts: readonly ConfigPart[]): Answers | null {
  if (!isRecord(body) || body.v !== 1) return null;
  const expected = ['v', ...parts.map((part) => ANSWER_KEY[part])];
  const keys = Object.keys(body);
  if (keys.length !== expected.length || !expected.every((key) => Object.prototype.hasOwnProperty.call(body, key))) return null;
  const answers: Answers = {};
  for (const part of parts) {
    const value = body[ANSWER_KEY[part]];
    if (!VALIDATORS[part](value)) return null;
    (answers as Record<ConfigPart, unknown>)[part] = value;
  }
  return answers;
}

// ── The request ─────────────────────────────────────────────────────────────────────────────────

function rest(transport: ConfigBundleTransport, ms: number): void {
  restingUntil = Math.max(restingUntil, transport.now() + ms);
}

async function send(batch: Batch): Promise<Answers | null> {
  const { transport } = batch;
  const session = await transport.session().catch(() => null);
  if (!session) return null;
  const parts = CONFIG_PARTS.filter((part) => batch.parts.has(part));
  let response: Response;
  try {
    response = await transport.fetch(platformUrl(`${CONFIG_BUNDLE_ROUTE}?parts=${parts.join(',')}`), {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${session.token}` },
    });
  } catch {
    rest(transport, CONFIG_BUNDLE_FAILURE_PAUSE_MS);
    return null;
  }
  if (response.status === 404 || response.status === 405) {
    rest(transport, CONFIG_BUNDLE_OFF_RECHECK_MS);
    return null;
  }
  let answers: Answers | null = null;
  // Exactly 200, the only status the route answers with a body to use. An error status carrying a
  // valid-looking body is still a failure.
  if (response.status === 200) {
    try {
      // A 200 that is not JSON is the SPA shell answering the route instead of the Worker.
      answers = parseAnswers(await response.json(), parts);
    } catch {
      answers = null;
    }
  }
  if (!answers) rest(transport, CONFIG_BUNDLE_FAILURE_PAUSE_MS);
  return answers;
}

function openBatch(transport: ConfigBundleTransport): Batch {
  const batch: Batch = { transport, parts: new Set(), answers: Promise.resolve(null) };
  // Sent at the first microtask: every part asked for synchronously in this task is in it by then.
  batch.answers = Promise.resolve().then(() => {
    if (collecting === batch) collecting = null;
    return send(batch);
  });
  return batch;
}

/**
 * This account's value for one part, or null — meaning "use your direct RPC". Never throws, never
 * rejects. Call it synchronously at the start of a fetcher so that parts asked for together share
 * one request.
 */
export function loadConfigPart<P extends ConfigPart>(
  part: P,
  transport: ConfigBundleTransport = defaultTransport,
): Promise<{ value: ConfigPartValues[P] } | null> {
  try {
    if (transport.now() < restingUntil) return Promise.resolve(null);
    if (!collecting || collecting.transport !== transport) collecting = openBatch(transport);
    const batch = collecting;
    batch.parts.add(part);
    return batch.answers.then(
      (answers) => (answers && Object.prototype.hasOwnProperty.call(answers, part)
        ? { value: answers[part] as ConfigPartValues[P] }
        : null),
      () => null,
    );
  } catch {
    return Promise.resolve(null);
  }
}
