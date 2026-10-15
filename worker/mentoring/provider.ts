/**
 * The RealtimeKit REST calls (worker/mentoring/), and nothing else: three endpoints, one timeout,
 * one shape of answer.
 *
 *   POST  /meetings                               → a meeting (recording, chat persistence, summaries off)
 *   POST  /meetings/{id}/participants             → a participant and the token that joins as them
 *   POST  /meetings/{id}/active-session/kick-all  → everyone still connected is dropped
 *   PATCH /meetings/{id}  {status: INACTIVE}      → the meeting refuses every token from now on
 *
 * under https://api.cloudflare.com/client/v4/accounts/{account}/realtime/kit/{app}, with the
 * account-owned token (Realtime Admin permission only) as the bearer.
 *
 * Ending a room takes the last two, in that order. A participant token lives a hundred days and
 * cannot be shortened, so INACTIVE is the real revocation — but INACTIVE only refuses NEW
 * sessions (the provider's FAQ): whoever is already connected stays until kicked. Kick first,
 * then close the door.
 *
 * Never throws on an HTTP answer, and never carries an answer's body out: a caller gets a short
 * code (rate_limited, timeout, network, server_error, client_error, bad_response) and, on 429, how
 * long the provider asked us to wait. A provider error body can echo our request — participant
 * names, ids — and a successful participant answer carries a token; neither belongs in an error,
 * a thrown message or a log line, so nothing here logs at all.
 *
 * The limits the budget (worker/mentoring/budget.ts) is sized against: 3 500 requests per five
 * minutes for RealtimeKit, and the same calls count towards the global Cloudflare API limit of
 * 1 200 per five minutes per token.
 */

export const PROVIDER_TIMEOUT_MS = 10_000;
export const DEFAULT_RETRY_AFTER_SECONDS = 60;
export const MAX_RETRY_AFTER_SECONDS = 3_600;

export type ProviderCode =
  | 'ok'
  | 'unconfigured'
  | 'rate_limited'
  | 'timeout'
  | 'network'
  | 'server_error'
  | 'client_error'
  | 'bad_response';

export interface ProviderResult<T> {
  ok: boolean;
  /** The HTTP status, 0 when no answer arrived. */
  status: number;
  data?: T;
  /** Only with `rate_limited`: seconds to wait before the next call, from the provider's Retry-After. */
  retryAfterSeconds?: number;
  code: ProviderCode;
}

export interface ProviderEnv {
  CLOUDFLARE_ACCOUNT_ID: string;
  REALTIMEKIT_APP_ID?: string;
  REALTIMEKIT_API_TOKEN?: string;
}

export interface ParticipantRequest {
  name: string;
  presetName: string;
  customParticipantId: string;
}

/** A meeting or participant id as the provider issues them; anything else never reaches a URL. */
const PROVIDER_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const ACCOUNT_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function isProviderId(value: unknown): value is string {
  return typeof value === 'string' && PROVIDER_ID_RE.test(value);
}

export function providerBaseUrl(env: ProviderEnv): string | null {
  if (!ACCOUNT_RE.test(env.CLOUDFLARE_ACCOUNT_ID ?? '') || !isProviderId(env.REALTIMEKIT_APP_ID)) return null;
  return `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/realtime/kit/${env.REALTIMEKIT_APP_ID}`;
}

/**
 * Retry-After as seconds (an integer or an HTTP date), clamped to [1, 3600]; the default when the
 * header is missing or unreadable.
 */
export function parseRetryAfter(header: string | null, now: number = Date.now()): number {
  const clamp = (seconds: number) => Math.min(MAX_RETRY_AFTER_SECONDS, Math.max(1, Math.ceil(seconds)));
  if (!header) return DEFAULT_RETRY_AFTER_SECONDS;
  const trimmed = header.trim();
  if (/^\d{1,6}$/.test(trimmed)) return clamp(Number(trimmed));
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return DEFAULT_RETRY_AFTER_SECONDS;
  return clamp((at - now) / 1000);
}

/** The provider's envelope is `{ success, data }`; the generic Cloudflare one is `{ success, result }`. */
function payloadOf(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object') return null;
  const envelope = body as Record<string, unknown>;
  const inner = envelope.data ?? envelope.result;
  return inner && typeof inner === 'object' && !Array.isArray(inner) ? inner as Record<string, unknown> : null;
}

async function call<T>(
  env: ProviderEnv,
  method: 'POST' | 'PATCH',
  path: string,
  body: Record<string, unknown>,
  pick: (payload: Record<string, unknown> | null) => T | null,
  doFetch: typeof fetch,
): Promise<ProviderResult<T>> {
  const base = providerBaseUrl(env);
  if (!base || !env.REALTIMEKIT_API_TOKEN) return { ok: false, status: 0, code: 'unconfigured' };
  let response: Response;
  try {
    response = await doFetch(`${base}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${env.REALTIMEKIT_API_TOKEN}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch (error) {
    const name = (error as Error)?.name;
    return { ok: false, status: 0, code: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network' };
  }
  if (response.status === 429) {
    const retryAfterSeconds = parseRetryAfter(response.headers.get('retry-after'));
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: 429, code: 'rate_limited', retryAfterSeconds };
  }
  if (response.status >= 500) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: response.status, code: 'server_error' };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: response.status, code: 'client_error' };
  }
  const parsed: unknown = await response.json().catch(() => null);
  const data = pick(payloadOf(parsed));
  if (data === null) return { ok: false, status: response.status, code: 'bad_response' };
  return { ok: true, status: response.status, data, code: 'ok' };
}

/** A meeting with every optional product switched off: nothing is recorded, kept or summarized. */
export function createMeeting(env: ProviderEnv, title: string, doFetch: typeof fetch = fetch): Promise<ProviderResult<{ id: string }>> {
  return call(
    env, 'POST', '/meetings',
    { title, record_on_start: false, persist_chat: false, summarize_on_end: false },
    (payload) => (payload && isProviderId(payload.id) ? { id: payload.id } : null),
    doFetch,
  );
}

/** One participant of one meeting; the answer's token is the credential the seal protects. */
export function addParticipant(
  env: ProviderEnv,
  meetingId: string,
  participant: ParticipantRequest,
  doFetch: typeof fetch = fetch,
): Promise<ProviderResult<{ id: string; token: string }>> {
  if (!isProviderId(meetingId)) return Promise.resolve({ ok: false, status: 0, code: 'client_error' });
  return call(
    env, 'POST', `/meetings/${meetingId}/participants`,
    { name: participant.name, preset_name: participant.presetName, custom_participant_id: participant.customParticipantId },
    (payload) => (
      payload && isProviderId(payload.id) && typeof payload.token === 'string' && payload.token.length > 0 && payload.token.length <= 8_192
        ? { id: payload.id, token: payload.token }
        : null
    ),
    doFetch,
  );
}

/**
 * Drops everyone still connected to the meeting. A 4xx that means "no active session" — the room
 * is empty, or was never entered — counts as done, since that is the state wanted; 401 and 403 do
 * not (the token lacks the Realtime permission, which the operator has to hear about), and a 429
 * is the provider's pause like anywhere else.
 */
export async function kickAllParticipants(env: ProviderEnv, meetingId: string, doFetch: typeof fetch = fetch): Promise<ProviderResult<null>> {
  if (!isProviderId(meetingId)) return { ok: false, status: 0, code: 'client_error' };
  const result = await call<null>(env, 'POST', `/meetings/${meetingId}/active-session/kick-all`, {}, () => null, doFetch);
  // The answer's body is nothing we need: a 2xx is the whole result.
  if (result.code === 'bad_response') return { ok: true, status: result.status, data: null, code: 'ok' };
  if (result.code === 'client_error' && result.status !== 401 && result.status !== 403) return { ok: true, status: result.status, data: null, code: 'ok' };
  return result;
}

/**
 * The meeting refuses every token from now on; a meeting the provider no longer knows counts as
 * ended. Call `kickAllParticipants` first — this alone leaves the people already in the room.
 */
export async function setMeetingInactive(env: ProviderEnv, meetingId: string, doFetch: typeof fetch = fetch): Promise<ProviderResult<null>> {
  if (!isProviderId(meetingId)) return { ok: false, status: 0, code: 'client_error' };
  const result = await call<null>(env, 'PATCH', `/meetings/${meetingId}`, { status: 'INACTIVE' }, () => null, doFetch);
  // The PATCH answer carries the meeting, which we do not need: a 2xx is the whole result.
  if (result.code === 'bad_response') return { ok: true, status: result.status, data: null, code: 'ok' };
  if (result.status === 404) return { ok: true, status: 404, data: null, code: 'ok' };
  return result;
}
