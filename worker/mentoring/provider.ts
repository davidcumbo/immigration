/**
 * The RealtimeKit REST calls (worker/mentoring/), and nothing else: five endpoints, one timeout,
 * one shape of answer.
 *
 *   GET   /presets                                → the app's presets: the health probe (checkProvider)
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
 * code (rate_limited, timeout, network, server_error, auth_error, client_error, bad_response) and,
 * on 429, how long the provider asked us to wait. A provider error body can echo our request —
 * participant names, ids — and a successful participant answer carries a token; neither belongs in
 * an error, a thrown message or a log line, so nothing here logs at all.
 *
 * 401 and 403 are `auth_error`: the platform's token is refused, or lacks the permission. That is a
 * fault of the PLATFORM, never of the row being worked on — retrying the row cannot fix it, and an
 * operator has to hear of it (2026-10-17: a refused token read as the row's fault parked a session
 * for good, and nobody was told). checkProvider adds `config_error`: the app or its presets are not
 * what the Worker is configured with. isPlatformFault names the two.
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
  | 'auth_error'
  | 'config_error'
  | 'client_error'
  | 'bad_response';

export type PlatformFault = 'auth_error' | 'config_error';

/**
 * The provider refused the platform itself — its credentials (auth_error) or its app and presets
 * (config_error) — so every other call would be refused alike, and no retry of a row can fix it.
 */
export function isPlatformFault(code: ProviderCode): code is PlatformFault {
  return code === 'auth_error' || code === 'config_error';
}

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

/** The preset each role joins with (config.ts); the probe checks the app holds both. */
export interface PresetEnv {
  REALTIMEKIT_PRESET_MENTOR?: string;
  REALTIMEKIT_PRESET_CLIENT?: string;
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
function innerOf(answer: unknown): unknown {
  if (!answer || typeof answer !== 'object') return null;
  const envelope = answer as Record<string, unknown>;
  return envelope.data ?? envelope.result ?? null;
}

/** The envelope's payload when it is one object (a meeting, a participant). */
function payloadOf(answer: unknown): Record<string, unknown> | null {
  const inner = innerOf(answer);
  return inner && typeof inner === 'object' && !Array.isArray(inner) ? inner as Record<string, unknown> : null;
}

/** `pick` reads the parsed answer — the whole envelope, since a list's paging sits beside its data. */
async function call<T>(
  env: ProviderEnv,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body: Record<string, unknown> | null,
  pick: (answer: unknown) => T | null,
  doFetch: typeof fetch,
): Promise<ProviderResult<T>> {
  const base = providerBaseUrl(env);
  if (!base || !env.REALTIMEKIT_API_TOKEN) return { ok: false, status: 0, code: 'unconfigured' };
  const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${env.REALTIMEKIT_API_TOKEN}` };
  if (body) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await doFetch(`${base}${path}`, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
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
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: response.status, code: 'auth_error' };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: response.status, code: 'client_error' };
  }
  const parsed: unknown = await response.json().catch(() => null);
  const data = pick(parsed);
  if (data === null) return { ok: false, status: response.status, code: 'bad_response' };
  return { ok: true, status: response.status, data, code: 'ok' };
}

/** One page of the app's presets: the names on it, and whether it holds every preset the app has. */
interface PresetPage {
  names: Set<string>;
  complete: boolean;
}

/**
 * `{ data: [{ id, name, … }], paging: { total_count, … } }`. The page is complete unless the paging
 * says the app has more presets than the page lists; names that are not strings are skipped.
 */
function readPresetPage(answer: unknown): PresetPage | null {
  const list = innerOf(answer);
  if (!Array.isArray(list)) return null;
  const names = new Set<string>();
  for (const preset of list) {
    const name = preset && typeof preset === 'object' ? (preset as Record<string, unknown>).name : undefined;
    if (typeof name === 'string') names.add(name);
  }
  const paging = answer && typeof answer === 'object' ? (answer as Record<string, unknown>).paging : undefined;
  const total = paging && typeof paging === 'object' ? (paging as Record<string, unknown>).total_count : undefined;
  return { names, complete: !(typeof total === 'number' && total > list.length) };
}

/**
 * The health probe: ONE `GET /presets`, ok only when the app lists BOTH presets the Worker joins
 * people with. The answer is a code and nothing of the list:
 *   ok            the token works and both presets exist;
 *   auth_error    401/403 — the platform's token is refused or lacks the permission;
 *   config_error  a 2xx without one of the presets, or another 4xx (a 404 is an app id the
 *                 account does not have);
 *   rate_limited, server_error, timeout, network — transient, they prove nothing either way; a 2xx
 *                 this module cannot read as the list, or a first page that does not hold the
 *                 whole list and misses a preset, reads as server_error for the same reason;
 *   unconfigured  a secret, the app id or a preset name is missing: no call is made.
 */
export async function checkProvider(env: ProviderEnv & PresetEnv, doFetch: typeof fetch = fetch): Promise<ProviderResult<null>> {
  const mentor = env.REALTIMEKIT_PRESET_MENTOR;
  const client = env.REALTIMEKIT_PRESET_CLIENT;
  if (!mentor || !client) return { ok: false, status: 0, code: 'unconfigured' };
  const result = await call(env, 'GET', '/presets', null, readPresetPage, doFetch);
  if (result.ok && result.data) {
    const { names, complete } = result.data;
    if (names.has(mentor) && names.has(client)) return { ok: true, status: result.status, data: null, code: 'ok' };
    return { ok: false, status: result.status, code: complete ? 'config_error' : 'server_error' };
  }
  if (result.code === 'client_error') return { ok: false, status: result.status, code: 'config_error' };
  if (result.code === 'bad_response') return { ok: false, status: result.status, code: 'server_error' };
  // Failures carry no data already; the retry-after travels with a 429.
  return result.code === 'rate_limited'
    ? { ok: false, status: result.status, code: 'rate_limited', retryAfterSeconds: result.retryAfterSeconds }
    : { ok: false, status: result.status, code: result.code };
}

/** A meeting with every optional product switched off: nothing is recorded, kept or summarized. */
export function createMeeting(env: ProviderEnv, title: string, doFetch: typeof fetch = fetch): Promise<ProviderResult<{ id: string }>> {
  return call(
    env, 'POST', '/meetings',
    { title, record_on_start: false, persist_chat: false, summarize_on_end: false },
    (answer) => {
      const payload = payloadOf(answer);
      return payload && isProviderId(payload.id) ? { id: payload.id } : null;
    },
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
    (answer) => {
      const payload = payloadOf(answer);
      return payload && isProviderId(payload.id) && typeof payload.token === 'string' && payload.token.length > 0 && payload.token.length <= 8_192
        ? { id: payload.id, token: payload.token }
        : null;
    },
    doFetch,
  );
}

/**
 * Drops everyone still connected to the meeting. A 4xx that means "no active session" — the room
 * is empty, or was never entered — counts as done, since that is the state wanted; 401 and 403 do
 * not (auth_error: the token lacks the Realtime permission, which the operator has to hear about),
 * and a 429 is the provider's pause like anywhere else.
 */
export async function kickAllParticipants(env: ProviderEnv, meetingId: string, doFetch: typeof fetch = fetch): Promise<ProviderResult<null>> {
  if (!isProviderId(meetingId)) return { ok: false, status: 0, code: 'client_error' };
  const result = await call<null>(env, 'POST', `/meetings/${meetingId}/active-session/kick-all`, {}, () => null, doFetch);
  // The answer's body is nothing we need: a 2xx is the whole result.
  if (result.code === 'bad_response') return { ok: true, status: result.status, data: null, code: 'ok' };
  if (result.code === 'client_error') return { ok: true, status: result.status, data: null, code: 'ok' };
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
