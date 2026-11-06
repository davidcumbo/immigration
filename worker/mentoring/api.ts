/**
 * Video mentoring — the HTTP routes in the main Worker (worker/mentoring/).
 *
 *   POST /api/mentoring/join      { bookingId }  → the caller's own participant token for the
 *                                                  session of that booking, inside its window
 *   GET  /api/mentoring/upcoming                 → the caller's sessions, three hours back and
 *                                                  three days ahead (never a token)
 *
 * The business's time zone is no longer set here: it is part of the specialist's weekly schedule
 * (availability_save, Hub › Horário), and bookings are stored as absolute instants.
 *
 * WHO MAY JOIN is decided by the database, on every request, as the caller: `mentoring_join_ticket`
 * answers one of ready | not_provisioned | too_early | ended | not_approved | unavailable from
 * primary-key reads under the caller's own JWT, and `unavailable` is ONE shape for every reason —
 * a missing booking, a stranger, a self-booking, a blocked pair, a business without a time zone,
 * a booking not made as a face-to-face (video) session — so the route cannot be used to learn
 * which booking ids exist. The Worker caches no part of that decision anywhere; the only memory
 * it keeps is the imported seal key.
 *
 * THE FAST PATH MAKES NO PROVIDER CALL. A ready session's token is already in the row, sealed; the
 * route opens it (seal.ts) and hands it over, no-store, with the meeting id the ticket carries and
 * the call screen's header — the service's title, the other party's name and picture (the ticket's,
 * cleaned here: normalizeUserText, and the platform's URL rules for the picture).
 * Only a session the cron has not reached yet (`not_provisioned`, inside the window) goes on
 * demand: the account is confirmed with Auth (a seat costs money from its first minute), a short
 * lease on the row is taken through the service-role allowlist below, and ONLY ONCE THE LEASE IS
 * HELD are the per-user mint limit and the platform-wide provider budget (budget.ts) charged — a
 * party retrying on PREPARING while the other holds the lease pays nothing beyond the join limit.
 * Then at most two RealtimeKit calls — the meeting if it is missing (titled with the service, never
 * an id) and ONE participant — and the token is sealed, recorded (releasing the lease, so the other
 * party or the cron can mint the missing role at once) and returned. The participant minted is the
 * caller's; when the caller's already exists it is the other party's, which is what turns the row
 * `ready` so the caller's own can be read back. Every other state is a number: 425 too early, 410
 * ended, 409 not approved, 404 unavailable (or off), 503 preparing with a Retry-After.
 *
 * NOBODY IS LOCKED OUT OF THEIR OWN SESSION (2026-10-17: a refused provider token failed every
 * mint, five failed joins spent the mint limit, and the next answer was "try again in 600 s"). The
 * mint limit's refusal is a PREPARING with a longer pause, never a 429; so is a provider that
 * refuses the platform itself (auth_error, config_error), which is also reported to the health
 * record (recordProviderHealth) so the admins hear of it; and no provider failure is terminal for
 * the row.
 *
 * EVERY JSON ANSWER of the join and upcoming routes carries `now`, the Worker's clock at response
 * time as ISO 8601, so the browser schedules its retries and the forced leave from the server's
 * clock (offset = now − Date.now()), never from its own alone.
 *
 * What gates the spending, in order: the flag and configuration, the session, the account's
 * compliance lock (423), the per-user join limit, the body, the ticket, then — on demand only —
 * the fresh account check, the lease, the per-user mint limit and the provider budget. Each fails
 * closed when it cannot answer. Logs are one line per outcome and carry no id, name or token.
 */

import { safeMediaSrc } from '../../src/lib/safeUrl';
import { normalizeUserText } from '../../src/lib/textSecurity';
import { cacheKeys } from '../cache/keys';
import type { RpcResult } from '../supabaseRpc';
import { allowJoinBudget, drainBudget, TOTAL_BUDGET_BUCKET } from './budget';
import { businessServed, mentoringEnabled, mentoringNumbers, type MentoringEnv } from './config';
import {
  addParticipant, createMeeting, isPlatformFault, setMeetingInactive, type PlatformFault, type ProviderResult,
} from './provider';
import { openSealed, seal, sealAad, toDatabaseBase64 } from './seal';

export const MENTORING_JOIN_ROUTE = '/api/mentoring/join';
export const MENTORING_UPCOMING_ROUTE = '/api/mentoring/upcoming';

/** A person waiting at the door retries every few seconds: twenty a minute, refused with a 429 for a minute. */
export const JOIN_RATE = { windowSeconds: 60, max: 20 } as const;
/**
 * On-demand minting is the expensive branch of a join: six per person in two minutes. Its refusal
 * is a PREPARING with PREPARING_BACKOFF_SECONDS, never a 429 — a party is never locked out of their
 * own session by it.
 */
export const MINT_RATE = { windowSeconds: 120, max: 6 } as const;
export const UPCOMING_RATE = { windowSeconds: 60, max: 60 } as const;
export const JOIN_BODY_MAX_BYTES = 512;
/** How long one join holds the row while it mints: two provider calls and three RPCs at the most. */
export const ON_DEMAND_LEASE_SECONDS = 30;
/** A person may stay this long after the end before the player sends them out. */
export const LEAVE_GRACE_MS = 15 * 60_000;
/** The answer to a 503 PREPARING: the lease is seconds long and the cron ticks every five minutes. */
export const PREPARING_RETRY_AFTER_SECONDS = 3;
/**
 * The PREPARING pause when this join may not mint now: its own mint limit, or a provider that
 * refuses the platform (auth_error, config_error). Longer than the lease's, short enough that the
 * session opens as soon as the limit or the provider lets it.
 */
export const PREPARING_BACKOFF_SECONDS = 20;
/** The cron's own backoff after a provider failure on demand: one tick. */
const ON_DEMAND_FAIL_RETRY_SECONDS = 60;
/** The longest pause a provider failure on demand asks of the person waiting. */
const ON_DEMAND_FAIL_ANSWER_MAX_SECONDS = 30;
const RPC_TIMEOUT_MS = 10_000;
export const PARTICIPANT_NAME_MAX = 80;
export const COUNTERPART_NAME_MAX = 120;
export const SERVICE_TITLE_MAX = 100;
/** The meeting's title when the service has none to give: a name, never an id. */
export const MEETING_TITLE_FALLBACK = 'HIMMIH TRIP';
/** How long the Worker remembers the provider verdict it last recorded (recordProviderHealth). */
export const PROVIDER_HEALTH_MEMORY_SECONDS = 3_600;
export const UPCOMING_MAX_ROWS = 200;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type MentoringRole = 'mentor' | 'client';

export interface MentoringDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string | null): Promise<string | null>;
  /** The confirmation that never trusts the signature alone (worker/index.ts getUserIdFresh): before anything is spent. */
  getUserIdFresh(token: string | null): Promise<string | null>;
  readBoundedJson<T>(request: Request, maxBytes: number): Promise<T>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
  /** The strongly consistent limiter (RateLimiter Durable Object); false = refuse. */
  allowRateLimit(subject: string, bucket: string, windowSeconds: number, max: number, cost?: number): Promise<boolean>;
  /** One PostgREST RPC as the caller (worker/supabaseRpc.ts). It RESOLVES on a non-2xx: every use checks `ok`. */
  callUserRpc(fn: string, args: Record<string, unknown>, token: string): Promise<RpcResult>;
  /** has_pending_compliance() as the caller; throws when the answer is unavailable, which locks. */
  hasPendingCompliance(token: string): Promise<boolean>;
  /** The platform's one wording of the compliance lock (worker/index.ts COMPLIANCE_LOCK_MESSAGE). */
  complianceMessage: string;
  /** ctx.waitUntil — recording the join after the response. */
  waitUntil?: (promise: Promise<unknown>) => void;
  fetch?: typeof fetch;
  now?: () => number;
}

export type MentoringServiceEnv = Pick<MentoringEnv, 'SUPABASE_URL' | 'SUPABASE_SERVICE_ROLE_KEY'>;

/**
 * Service-role functions the mentoring code may call — and nothing else with that key. Every one
 * of them is the cron's or the on-demand join's half of a lease protocol on mentoring_sessions, or
 * the provider's health record; the per-viewer decisions (`mentoring_join_ticket`,
 * `mentoring_mark_joined`, `mentoring_upcoming`) run as the caller and are deliberately absent.
 */
export const MENTORING_SERVICE_RPCS = new Set([
  'mentoring_materialize_due',
  'mentoring_provision_claim',
  'mentoring_on_demand_claim',
  'mentoring_provision_record',
  'mentoring_provision_fail',
  'mentoring_close_claim',
  'mentoring_close_record',
  'mentoring_provider_health_record',
]);

function logEvent(msg: string, fields: Record<string, unknown> = {}): void {
  // Structured, payload-free: outcomes and counts only — never ids, names, bodies or credentials.
  console.log(JSON.stringify({ msg, ...fields }));
}

export async function mentoringServiceRpc(
  env: MentoringServiceEnv,
  fn: string,
  args: Record<string, unknown>,
  doFetch: typeof fetch = fetch,
): Promise<RpcResult> {
  if (!MENTORING_SERVICE_RPCS.has(fn)) throw new Error(`mentoring service rpc not allowed: ${fn}`);
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, status: 503, data: null };
  const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  const data: any = await response.json().catch(() => null);
  if (!response.ok) logEvent('mentoring_service_rpc_failed', { fn, status: response.status, code: data?.code });
  return { ok: response.ok, status: response.status, data };
}

/** What the Worker can say of the provider for certain: it works, or it refuses the platform. */
export type ProviderVerdict = 'ok' | PlatformFault;

/**
 * The Worker's verdict on the provider, into the database (mentoring_provider_health_record: the
 * console shows it, and its healthy → failing transition tells every admin). Sent only when it
 * differs from the verdict this Worker last recorded, remembered in KV for an hour, so a healthy
 * platform costs no database call per tick; without KV, or when KV cannot answer, it is sent anyway
 * — the function dedupes. Remembered only once the database took it. Never throws.
 */
export async function recordProviderHealth(
  env: MentoringServiceEnv & Pick<MentoringEnv, 'CACHE_KV'>,
  verdict: ProviderVerdict,
  doFetch: typeof fetch = fetch,
): Promise<void> {
  const key = cacheKeys.mentoringProviderHealth();
  try {
    if (env.CACHE_KV && (await env.CACHE_KV.get(key)) === verdict) return;
  } catch {
    // KV could not answer: the database is asked anyway.
  }
  const recorded = await mentoringServiceRpc(env, 'mentoring_provider_health_record', {
    p_ok: verdict === 'ok', p_code: verdict,
  }, doFetch).catch(() => null);
  if (!recorded?.ok) return;
  await env.CACHE_KV?.put(key, verdict, { expirationTtl: PROVIDER_HEALTH_MEMORY_SECONDS }).catch(() => {});
}

// ── Answers ──────────────────────────────────────────────────────────────────────────────
// The contract's codes travel in `error` (what the client branches on) and in `code` (what the
// shared WorkerApiError reads); `message` is for a person.

const UNAUTHORIZED = { error: 'Invalid or expired session.', code: 'UNAUTHORIZED' };
const OFF = { error: 'MENTORING_OFF', code: 'MENTORING_OFF', message: 'Video mentoring is not available.' };
const UNAVAILABLE = { error: 'UNAVAILABLE', code: 'UNAVAILABLE', message: 'This session is not available.' };
const PREPARING = { error: 'PREPARING', code: 'PREPARING', message: 'The session is being prepared. Try again in a moment.', retryAfterSeconds: PREPARING_RETRY_AFTER_SECONDS };
const SERVER_ERROR = { error: 'Video mentoring is temporarily unavailable.', code: 'SERVER_ERROR', retryAfterSeconds: 15 };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isRole = (value: unknown): value is MentoringRole => value === 'mentor' || value === 'client';
const isoOrNull = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
};

/** The Worker's clock, ISO 8601, read when the answer is built. */
const clockIso = (deps: Pick<MentoringDeps, 'now'>): string => new Date((deps.now ?? Date.now)()).toISOString();

/**
 * The same deps with `json` stamping `now` onto every object body, so a route that uses them
 * cannot answer without the clock — the browser's timers depend on it being there every time.
 */
function withClock(deps: MentoringDeps): MentoringDeps {
  return {
    ...deps,
    json: (data, status, extra) => deps.json(isRecord(data) ? { ...data, now: clockIso(deps) } : data, status, extra),
  };
}

function rateLimited(deps: MentoringDeps, windowSeconds: number): Response {
  return deps.json(
    { error: 'Too many requests. Please slow down.', code: 'RATE_LIMITED', retryAfterSeconds: windowSeconds },
    429,
    { 'Retry-After': String(windowSeconds) },
  );
}

function preparing(deps: MentoringDeps, retryAfterSeconds = PREPARING_RETRY_AFTER_SECONDS): Response {
  return deps.json({ ...PREPARING, retryAfterSeconds }, 503, { 'Retry-After': String(retryAfterSeconds) });
}

function serverError(deps: MentoringDeps): Response {
  return deps.json(SERVER_ERROR, 503, { 'Retry-After': String(SERVER_ERROR.retryAfterSeconds) });
}

async function readBody<T>(request: Request, deps: MentoringDeps, maxBytes: number): Promise<T | Response> {
  try {
    return await deps.readBoundedJson<T>(request, maxBytes);
  } catch (error) {
    return deps.json(
      { error: error instanceof RangeError ? 'Request body too large.' : 'Invalid request body.', code: 'INVALID_INPUT' },
      error instanceof RangeError ? 413 : 400,
    );
  }
}

/** What the call screen shows above the call: the service, and the person on the other side. */
interface CallHeader {
  /** The service's title, cleaned and bounded; '' when the booking has none. */
  serviceTitle: string;
  /** The other party as the upcoming list names them (mentoring_upcoming): cleaned, bounded, '' when unknown. */
  counterpartName: string;
  /** The other party's picture, by the platform's URL rules (counterpartAvatar), or null. */
  counterpartAvatarUrl: string | null;
}

/** The one shape a joined person receives. No-store: a bearer token must never land in any cache. */
function tokenResponse(
  deps: MentoringDeps,
  session: { authToken: string; role: MentoringRole; startsAt: string; endsAt: string; meetingId: string | null },
  header: CallHeader,
): Response {
  const leaveAt = new Date(Date.parse(session.endsAt) + LEAVE_GRACE_MS).toISOString();
  return deps.json(
    {
      authToken: session.authToken, role: session.role, startsAt: session.startsAt, endsAt: session.endsAt, leaveAt, meetingId: session.meetingId,
      serviceTitle: header.serviceTitle, counterpartName: header.counterpartName, counterpartAvatarUrl: header.counterpartAvatarUrl,
    },
    200,
    { 'Cache-Control': 'no-store' },
  );
}

/** The display name the other party sees in the call: cleaned, bounded, never empty. */
export function participantName(raw: unknown, role: MentoringRole): string {
  const name = normalizeUserText(raw, PARTICIPANT_NAME_MAX).trim();
  return name || (role === 'mentor' ? 'Mentor' : 'Participante');
}

/** The meeting's title, which the call screen shows both parties: the service's title, cleaned and bounded — never an id. */
export function meetingTitle(raw: unknown): string {
  return normalizeUserText(raw, SERVICE_TITLE_MAX).trim() || MEETING_TITLE_FALLBACK;
}

/** The other party's picture as the browser may load it, by the platform's one rule for pictures (safeMediaSrc), or null. */
export function counterpartAvatar(raw: unknown): string | null {
  return safeMediaSrc(raw) ?? null;
}

interface Ticket {
  state: string;
  role: MentoringRole | null;
  sessionId: string | null;
  businessId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  joinOpensAt: string | null;
  tokenSealed: unknown;
  joinedRecorded: boolean;
  meetingId: string | null;
  header: CallHeader;
}

function readTicket(data: unknown): Ticket | null {
  if (!isRecord(data) || typeof data.state !== 'string') return null;
  return {
    state: data.state,
    role: isRole(data.role) ? data.role : null,
    sessionId: typeof data.session_id === 'string' && UUID_RE.test(data.session_id) ? data.session_id : null,
    businessId: typeof data.business_id === 'string' ? data.business_id : null,
    startsAt: isoOrNull(data.starts_at),
    endsAt: isoOrNull(data.ends_at),
    joinOpensAt: isoOrNull(data.join_opens_at),
    tokenSealed: data.token_sealed,
    joinedRecorded: data.joined_recorded === true,
    // Carried by the ready, not_provisioned, too_early and ended shapes (null until the meeting
    // exists); the fast path returns it as `meetingId` without a second read.
    meetingId: typeof data.provider_meeting_id === 'string' && data.provider_meeting_id ? data.provider_meeting_id : null,
    // Carried by every shape that names a role (never by `unavailable`), raw from the database.
    header: {
      serviceTitle: normalizeUserText(data.service_title, SERVICE_TITLE_MAX).trim(),
      counterpartName: normalizeUserText(data.counterpart_name, COUNTERPART_NAME_MAX).trim(),
      counterpartAvatarUrl: counterpartAvatar(data.counterpart_avatar_url),
    },
  };
}

/**
 * The join after the response, once per party per session (the function coalesces, and works as
 * soon as the caller's own token exists — the fast path and a just-minted token alike).
 */
function recordJoin(deps: MentoringDeps, token: string, bookingId: string): void {
  const work = deps.callUserRpc('mentoring_mark_joined', { p_booking_id: bookingId }, token).catch(() => null);
  if (deps.waitUntil) deps.waitUntil(work);
}

/** A ready ticket turned into the answer: the caller's sealed token opened under its own session and role. */
async function answerReady(env: MentoringEnv, deps: MentoringDeps, token: string, bookingId: string, ticket: Ticket): Promise<Response> {
  if (!ticket.role || !ticket.sessionId || !ticket.startsAt || !ticket.endsAt) return serverError(deps);
  const authToken = await openSealed(ticket.tokenSealed, sealAad(ticket.sessionId, ticket.role), env.MENTORING_TOKEN_KEY!, env.MENTORING_TOKEN_KEY_PREVIOUS);
  if (authToken === null) {
    // Sealed under a key this Worker no longer has, or a damaged row: the cron cannot repair a
    // ready row, so this is for the operator (rotate MENTORING_TOKEN_KEY_PREVIOUS back).
    logEvent('mentoring_join', { state: 'ready', status: 503, reason: 'seal' });
    return serverError(deps);
  }
  if (!ticket.joinedRecorded) recordJoin(deps, token, bookingId);
  logEvent('mentoring_join', { state: 'ready', status: 200, role: ticket.role });
  return tokenResponse(deps, { authToken, role: ticket.role, startsAt: ticket.startsAt, endsAt: ticket.endsAt, meetingId: ticket.meetingId }, ticket.header);
}

export async function handleMentoringJoin(request: Request, env: MentoringEnv, rawDeps: MentoringDeps): Promise<Response> {
  const deps = withClock(rawDeps);
  if (!mentoringEnabled(env)) return deps.json(OFF, 404);
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json(UNAUTHORIZED, 401);

  // The compliance veto every spending route has; an unavailable answer never unlocks.
  let locked: boolean;
  try {
    locked = await deps.hasPendingCompliance(token);
  } catch {
    return serverError(deps);
  }
  if (locked) return deps.json({ error: deps.complianceMessage, code: 'FORBIDDEN' }, 423);

  // Fail closed: a limiter that cannot answer refuses (a join is cheap to retry).
  if (!(await deps.allowRateLimit(userId, 'mentoring-join', JOIN_RATE.windowSeconds, JOIN_RATE.max).catch(() => false))) {
    return rateLimited(deps, JOIN_RATE.windowSeconds);
  }

  const body = await readBody<{ bookingId?: unknown }>(request, deps, JOIN_BODY_MAX_BYTES);
  if (body instanceof Response) return body;
  const bookingId = typeof body?.bookingId === 'string' ? body.bookingId.trim().toLowerCase() : '';
  if (!UUID_RE.test(bookingId)) return deps.json({ error: 'Invalid booking id.', code: 'INVALID_INPUT' }, 400);

  // The decision, as the caller. callUserRpc resolves on a non-2xx, so `ok` is the whole check.
  const result = await deps.callUserRpc('mentoring_join_ticket', { p_booking_id: bookingId }, token).catch(() => null);
  const ticket = result?.ok ? readTicket(result.data) : null;
  if (!ticket) {
    logEvent('mentoring_join', { state: 'rpc', status: 503, rpcStatus: result?.status ?? 0 });
    return serverError(deps);
  }
  // One shape for every reason, before anything that could tell the reasons apart.
  if (ticket.state === 'unavailable') return deps.json(UNAVAILABLE, 404);
  if (!businessServed(env, ticket.businessId)) return deps.json(OFF, 404);

  switch (ticket.state) {
    case 'not_approved':
      return deps.json({ error: 'NOT_APPROVED', code: 'NOT_APPROVED', message: 'This booking is not approved.' }, 409);
    case 'ended':
      return deps.json({ error: 'ENDED', code: 'ENDED', message: 'This session has ended.' }, 410);
    case 'too_early':
      return deps.json({ error: 'TOO_EARLY', code: 'TOO_EARLY', message: 'The session has not opened yet.', joinOpensAt: ticket.joinOpensAt }, 425);
    case 'ready':
      return answerReady(env, deps, token, bookingId, ticket);
    case 'not_provisioned':
      return provisionOnDemand(env, deps, token, userId, bookingId, ticket);
    default:
      logEvent('mentoring_join', { state: 'unknown', status: 503 });
      return serverError(deps);
  }
}

// ── On demand ───────────────────────────────────────────────────────────────────────────

interface Claim {
  sessionId: string;
  lease: string;
  role: MentoringRole;
  meetingId: string | null;
  mentorName: unknown;
  clientName: unknown;
  /** The booking's service title, raw: the meeting is created with meetingTitle(serviceTitle). */
  serviceTitle: unknown;
  hasMentorToken: boolean;
  hasClientToken: boolean;
}

function readClaim(data: Record<string, unknown>): Claim | null {
  if (typeof data.session_id !== 'string' || !UUID_RE.test(data.session_id)) return null;
  if (typeof data.lease_token !== 'string' || !UUID_RE.test(data.lease_token)) return null;
  if (!isRole(data.role)) return null;
  return {
    sessionId: data.session_id,
    lease: data.lease_token,
    role: data.role,
    meetingId: typeof data.provider_meeting_id === 'string' && data.provider_meeting_id ? data.provider_meeting_id : null,
    mentorName: data.mentor_name,
    clientName: data.client_name,
    serviceTitle: data.service_title,
    hasMentorToken: data.has_mentor_token === true,
    hasClientToken: data.has_client_token === true,
  };
}

/** A refusal of the platform seen by a join, told to the health record after the response (best effort). */
function reportPlatformFault(env: MentoringEnv, deps: MentoringDeps, doFetch: typeof fetch, fault: PlatformFault): void {
  const work = recordProviderHealth(env, fault, doFetch).catch(() => null);
  if (deps.waitUntil) deps.waitUntil(work);
}

/**
 * Releases the lease with a short code and a retry — never terminal: whatever the provider said,
 * the row stays claimable (20261017160000). Returns the pause the PREPARING answer asks for: after
 * a refusal of the platform itself (auth_error, config_error), which is also reported to the health
 * record, PREPARING_BACKOFF_SECONDS; otherwise the row's retry, at most thirty seconds.
 */
async function failProvision(env: MentoringEnv, deps: MentoringDeps, doFetch: typeof fetch, claim: Claim, failure: ProviderResult<unknown>): Promise<number> {
  const retryAfterSeconds = failure.code === 'rate_limited'
    ? (failure.retryAfterSeconds ?? ON_DEMAND_FAIL_RETRY_SECONDS)
    : ON_DEMAND_FAIL_RETRY_SECONDS;
  if (failure.code === 'rate_limited') {
    // The provider asked for a pause: nobody else should spend this window either.
    await drainBudget(deps.allowRateLimit, TOTAL_BUDGET_BUCKET, mentoringNumbers(env).apiBudgetPer5Min);
  }
  await mentoringServiceRpc(env, 'mentoring_provision_fail', {
    p_session_id: claim.sessionId,
    p_lease: claim.lease,
    p_retry_after_seconds: retryAfterSeconds,
    p_code: `provider_${failure.code}`.slice(0, 64),
    p_terminal: false,
  }, doFetch).catch(() => null);
  if (isPlatformFault(failure.code)) {
    reportPlatformFault(env, deps, doFetch, failure.code);
    return PREPARING_BACKOFF_SECONDS;
  }
  return Math.min(retryAfterSeconds, ON_DEMAND_FAIL_ANSWER_MAX_SECONDS);
}

/**
 * A lease given back untouched — a record that records nothing and only releases — when this
 * request may not spend after all (its mint limit, or the platform's budget). Not a failure of the
 * row: no attempt is burnt, no error is remembered, and the other party or the cron can take the
 * lease at once instead of waiting for it to expire.
 */
async function releaseClaim(env: MentoringEnv, doFetch: typeof fetch, claim: Claim): Promise<void> {
  await mentoringServiceRpc(env, 'mentoring_provision_record', {
    p_session_id: claim.sessionId, p_lease: claim.lease, p_meeting_id: null, p_role: null, p_participant_id: null, p_token_sealed: null, p_release_lease: true,
  }, doFetch).catch(() => null);
}

/** A 503 PREPARING, logged with the step that stopped the on-demand path. */
function notYet(deps: MentoringDeps, reason: string, fields: Record<string, unknown> = {}, retryAfterSeconds = PREPARING_RETRY_AFTER_SECONDS): Response {
  logEvent('mentoring_join', { state: 'not_provisioned', status: 503, reason, ...fields });
  return preparing(deps, retryAfterSeconds);
}

/**
 * The lease on the row, under the service role. The database re-checks the party, the approval,
 * the window and the time zone itself; the Worker trusts nothing it learned from the ticket a
 * moment ago. Either the claim to work on, or the answer that ends the request.
 */
async function claimOnDemand(env: MentoringEnv, deps: MentoringDeps, doFetch: typeof fetch, token: string, userId: string, bookingId: string): Promise<Claim | Response> {
  const claimed = await mentoringServiceRpc(env, 'mentoring_on_demand_claim', {
    p_user_id: userId, p_booking_id: bookingId, p_lease_seconds: ON_DEMAND_LEASE_SECONDS,
  }, doFetch).catch(() => null);
  if (!claimed?.ok || !isRecord(claimed.data) || typeof claimed.data.state !== 'string') {
    logEvent('mentoring_join', { state: 'not_provisioned', status: 503, reason: 'claim', rpcStatus: claimed?.status ?? 0 });
    return serverError(deps);
  }
  switch (claimed.data.state) {
    case 'unavailable': return deps.json(UNAVAILABLE, 404);
    case 'busy': return notYet(deps, 'busy');
    case 'ready': return answerFromTicket(env, deps, token, bookingId, 'ready_meanwhile');
    case 'claimed': {
      const claim = readClaim(claimed.data);
      if (claim) return claim;
      logEvent('mentoring_join', { state: 'not_provisioned', status: 503, reason: 'claim_shape' });
      return serverError(deps);
    }
    default:
      logEvent('mentoring_join', { state: 'not_provisioned', status: 503, reason: 'claim_state' });
      return serverError(deps);
  }
}

/**
 * The row's meeting: the one it has, or a new one recorded at once so a later failure never
 * creates a second. The record keeps the lease — the participant's record follows under it. A
 * record the database refuses (the lease ran out, or the session closed meanwhile) leaves a
 * meeting nobody will ever point at: it is set INACTIVE right here, best effort, on the second of
 * the two calls this join already paid for (the participant it will not mint).
 */
async function ensureMeeting(env: MentoringEnv, deps: MentoringDeps, doFetch: typeof fetch, claim: Claim): Promise<string | Response> {
  if (claim.meetingId) return claim.meetingId;
  const created = await createMeeting(env, meetingTitle(claim.serviceTitle), doFetch);
  if (!created.ok || !created.data) {
    const retry = await failProvision(env, deps, doFetch, claim, created);
    return notYet(deps, 'meeting', { provider: created.code, providerStatus: created.status }, retry);
  }
  const recorded = await mentoringServiceRpc(env, 'mentoring_provision_record', {
    p_session_id: claim.sessionId, p_lease: claim.lease, p_meeting_id: created.data.id, p_role: null, p_participant_id: null, p_token_sealed: null,
  }, doFetch).catch(() => null);
  if (!recorded?.ok || recorded.data !== true) {
    // Nobody was ever in it, so INACTIVE alone ends it; the answer does not matter (never throws).
    const orphaned = await setMeetingInactive(env, created.data.id, doFetch);
    return notYet(deps, 'record_meeting', { orphanEnded: orphaned.ok });
  }
  return created.data.id;
}

/**
 * Which participant this join mints: the caller's, or — when the caller's token already exists —
 * the other party's, which completes the row so the caller's can be read back. Null when both exist.
 */
export function roleToMint(claim: Pick<Claim, 'role' | 'hasMentorToken' | 'hasClientToken'>): MentoringRole | null {
  const other: MentoringRole = claim.role === 'mentor' ? 'client' : 'mentor';
  const has = (role: MentoringRole) => (role === 'mentor' ? claim.hasMentorToken : claim.hasClientToken);
  if (!has(claim.role)) return claim.role;
  if (!has(other)) return other;
  return null;
}

/**
 * One participant minted, sealed and recorded under the lease — and the lease released with that
 * record (`p_release_lease`), this being the on-demand path's last write: the other party, or the
 * cron, can mint the missing role at once. The plaintext token comes back for the caller alone.
 */
async function mintParticipant(env: MentoringEnv, deps: MentoringDeps, doFetch: typeof fetch, claim: Claim, meetingId: string, role: MentoringRole): Promise<string | Response> {
  const participant = await addParticipant(env, meetingId, {
    name: participantName(role === 'mentor' ? claim.mentorName : claim.clientName, role),
    presetName: role === 'mentor' ? env.REALTIMEKIT_PRESET_MENTOR! : env.REALTIMEKIT_PRESET_CLIENT!,
    // No account id leaves the platform: the session and the role are enough to tell participants apart.
    customParticipantId: `${claim.sessionId}:${role}`,
  }, doFetch);
  if (!participant.ok || !participant.data) {
    const retry = await failProvision(env, deps, doFetch, claim, participant);
    return notYet(deps, 'participant', { provider: participant.code, providerStatus: participant.status }, retry);
  }
  const sealed = await seal(participant.data.token, sealAad(claim.sessionId, role), env.MENTORING_TOKEN_KEY!);
  const stored = await mentoringServiceRpc(env, 'mentoring_provision_record', {
    p_session_id: claim.sessionId, p_lease: claim.lease, p_meeting_id: meetingId,
    p_role: role, p_participant_id: participant.data.id, p_token_sealed: toDatabaseBase64(sealed), p_release_lease: true,
  }, doFetch).catch(() => null);
  // The lease ran out under us: the token is not in the row, so it is not handed out either.
  if (!stored?.ok || stored.data !== true) return notYet(deps, 'record_participant');
  return participant.data.token;
}

/**
 * The session the cron has not reached yet, prepared by the person who is already waiting for it:
 * the account confirmed, a lease, and only then the limits charged; the meeting if missing, ONE
 * participant, and the token straight from the provider's answer — sealed for the row, plaintext
 * for the caller. Anything that goes wrong releases the lease with a retry and answers 503
 * PREPARING; the caller retries in seconds, the cron in minutes.
 */
async function provisionOnDemand(env: MentoringEnv, deps: MentoringDeps, token: string, userId: string, bookingId: string, ticket: Ticket): Promise<Response> {
  const doFetch = deps.fetch ?? fetch;
  // A seat costs money from its first minute: Auth confirms the account before anything is spent
  // (cached a minute per isolate, so a party retrying on PREPARING is not a burst of Auth calls).
  const fresh = await deps.getUserIdFresh(token).catch(() => null);
  if (fresh !== userId) return deps.json(UNAUTHORIZED, 401);

  const claim = await claimOnDemand(env, deps, doFetch, token, userId, bookingId);
  if (claim instanceof Response) return claim;

  // Charged only with the lease in hand: busy, ready and unavailable cost nothing beyond the join
  // limit, so a party retrying on PREPARING is never locked out of the mint it will eventually make.
  // Its refusal is a longer PREPARING, not a 429: the person keeps their place at the door.
  if (!(await deps.allowRateLimit(userId, 'mentoring-mint', MINT_RATE.windowSeconds, MINT_RATE.max).catch(() => false))) {
    await releaseClaim(env, doFetch, claim);
    return notYet(deps, 'mint_limit', {}, PREPARING_BACKOFF_SECONDS);
  }
  if (!(await allowJoinBudget(deps.allowRateLimit, mentoringNumbers(env).apiBudgetPer5Min))) {
    await releaseClaim(env, doFetch, claim);
    return notYet(deps, 'budget');
  }

  const meetingId = await ensureMeeting(env, deps, doFetch, claim);
  if (meetingId instanceof Response) return meetingId;

  const role = roleToMint(claim);
  if (role === null) return answerFromTicket(env, deps, token, bookingId, 'complete_meanwhile');
  const authToken = await mintParticipant(env, deps, doFetch, claim, meetingId, role);
  if (authToken instanceof Response) return authToken;
  // The other party's token was the missing one: the row is ready now, and the caller's is in it.
  if (role !== claim.role) return answerFromTicket(env, deps, token, bookingId, 'completed');

  // The caller's own token, straight from the provider's answer; the times and the header are the ticket's.
  if (!ticket.startsAt || !ticket.endsAt) return answerFromTicket(env, deps, token, bookingId, 'minted');
  recordJoin(deps, token, bookingId);
  logEvent('mentoring_join', { state: 'not_provisioned', status: 200, role: claim.role, reason: 'minted' });
  return tokenResponse(deps, { authToken, role: claim.role, startsAt: ticket.startsAt, endsAt: ticket.endsAt, meetingId }, ticket.header);
}

/** The row changed under this request (the cron, or the other party): read the ticket once more. */
async function answerFromTicket(env: MentoringEnv, deps: MentoringDeps, token: string, bookingId: string, reason: string): Promise<Response> {
  const result = await deps.callUserRpc('mentoring_join_ticket', { p_booking_id: bookingId }, token).catch(() => null);
  const ticket = result?.ok ? readTicket(result.data) : null;
  if (ticket?.state === 'ready') return answerReady(env, deps, token, bookingId, ticket);
  logEvent('mentoring_join', { state: 'not_provisioned', status: 503, reason });
  return preparing(deps);
}

// ── Upcoming ────────────────────────────────────────────────────────────────────────────

export interface UpcomingSession {
  bookingId: string;
  role: MentoringRole;
  startsAt: string;
  endsAt: string;
  joinOpensAt: string;
  status: string | null;
  counterpartName: string;
}

/**
 * One row of mentoring_upcoming() as the client sees it, beside the business it belongs to. The
 * function's rows carry `business_id` for the pilot filter; it is read here and goes no further —
 * the session the browser receives is built field by field, so nothing else in a row leaks either.
 * A row that does not hold together is dropped.
 */
export function readUpcomingRow(row: unknown): { session: UpcomingSession; businessId: string | null } | null {
  if (!isRecord(row)) return null;
  const startsAt = isoOrNull(row.starts_at);
  const endsAt = isoOrNull(row.ends_at);
  const joinOpensAt = isoOrNull(row.join_opens_at);
  if (typeof row.booking_id !== 'string' || !UUID_RE.test(row.booking_id) || !isRole(row.role) || !startsAt || !endsAt || !joinOpensAt) return null;
  return {
    session: {
      bookingId: row.booking_id,
      role: row.role,
      startsAt,
      endsAt,
      joinOpensAt,
      status: typeof row.status === 'string' ? row.status.slice(0, 32) : null,
      counterpartName: normalizeUserText(row.counterpart_name, COUNTERPART_NAME_MAX).trim(),
    },
    businessId: typeof row.business_id === 'string' ? row.business_id : null,
  };
}

export async function handleMentoringUpcoming(request: Request, env: MentoringEnv, rawDeps: MentoringDeps): Promise<Response> {
  const deps = withClock(rawDeps);
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json(UNAUTHORIZED, 401);
  if (!mentoringEnabled(env)) return deps.json({ enabled: false, sessions: [] }, 200);
  if (!(await deps.allowRateLimit(userId, 'mentoring-upcoming', UPCOMING_RATE.windowSeconds, UPCOMING_RATE.max).catch(() => false))) {
    return rateLimited(deps, UPCOMING_RATE.windowSeconds);
  }
  const result = await deps.callUserRpc('mentoring_upcoming', {}, token).catch(() => null);
  if (!result?.ok || !Array.isArray(result.data)) {
    logEvent('mentoring_upcoming', { status: 503, rpcStatus: result?.status ?? 0 });
    return serverError(deps);
  }
  const sessions: UpcomingSession[] = [];
  for (const raw of result.data.slice(0, UPCOMING_MAX_ROWS)) {
    const row = readUpcomingRow(raw);
    // In pilot mode a row must name a pilot business to be listed; a row without one is not.
    if (!row || !businessServed(env, row.businessId)) continue;
    sessions.push(row.session);
  }
  return deps.json({ enabled: true, sessions }, 200);
}
