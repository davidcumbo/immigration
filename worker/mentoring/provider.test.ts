/**
 * The RealtimeKit calls (worker/mentoring/provider.ts): the URLs, the bearer, the bodies, the
 * timeout, Retry-After, and the promise that no answer body ever leaves the module.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  addParticipant, createMeeting, kickAllParticipants, parseRetryAfter, providerBaseUrl, PROVIDER_TIMEOUT_MS, setMeetingInactive, type ProviderEnv,
} from './provider';

const env: ProviderEnv = { CLOUDFLARE_ACCOUNT_ID: 'acct-1', REALTIMEKIT_APP_ID: 'app-1', REALTIMEKIT_API_TOKEN: 'rtk-admin-token' };
const BASE = 'https://api.cloudflare.com/client/v4/accounts/acct-1/realtime/kit/app-1';

type Seen = { url: string; init: RequestInit };
function answering(status: number, body: unknown = {}, headers: Record<string, string> = {}) {
  const seen: Seen[] = [];
  const doFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), init: init ?? {} });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  }) as unknown as typeof fetch;
  return { seen, doFetch };
}

describe('the calls', () => {
  it('creates a meeting with recording, chat persistence and summaries off, as the admin bearer', async () => {
    const { seen, doFetch } = answering(200, { success: true, data: { id: 'bbb-meeting-1', title: 'Mentoring' } });
    const result = await createMeeting(env, 'Mentoring 1', doFetch);
    expect(result).toEqual({ ok: true, status: 200, data: { id: 'bbb-meeting-1' }, code: 'ok' });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(`${BASE}/meetings`);
    expect(seen[0].init.method).toBe('POST');
    const headers = seen[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer rtk-admin-token');
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ title: 'Mentoring 1', record_on_start: false, persist_chat: false, summarize_on_end: false });
    expect(seen[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it('adds a participant with the preset and the custom id, and returns id and token', async () => {
    const { seen, doFetch } = answering(201, { success: true, data: { id: 'p-1', token: 'eyJ.participant.token' } });
    const result = await addParticipant(env, 'm-1', { name: 'Ana', presetName: 'mentor', customParticipantId: 's-1:mentor' }, doFetch);
    expect(result).toEqual({ ok: true, status: 201, data: { id: 'p-1', token: 'eyJ.participant.token' }, code: 'ok' });
    expect(seen[0].url).toBe(`${BASE}/meetings/m-1/participants`);
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ name: 'Ana', preset_name: 'mentor', custom_participant_id: 's-1:mentor' });
  });

  it('reads the generic Cloudflare envelope (`result`) as well as the provider one (`data`)', async () => {
    const { doFetch } = answering(200, { success: true, result: { id: 'm-2' } });
    expect((await createMeeting(env, 'x', doFetch)).data).toEqual({ id: 'm-2' });
  });

  it('kicks everyone with POST …/active-session/kick-all; an empty room (a 4xx that is not 401/403) counts as kicked', async () => {
    const { seen, doFetch } = answering(200, { success: true, data: {} });
    expect(await kickAllParticipants(env, 'm-1', doFetch)).toEqual({ ok: true, status: 200, data: null, code: 'ok' });
    expect(seen[0].url).toBe(`${BASE}/meetings/m-1/active-session/kick-all`);
    expect(seen[0].init.method).toBe('POST');
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe('Bearer rtk-admin-token');
    expect(JSON.parse(String(seen[0].init.body))).toEqual({});
    // No active session: nobody is in the room, which is the state wanted.
    for (const status of [400, 404, 409, 422]) {
      expect((await kickAllParticipants(env, 'm-1', answering(status, { success: false, errors: [{ message: 'no active session' }] }).doFetch)).ok, String(status)).toBe(true);
    }
    // The token lacks the permission, the provider is down, or asks for a pause: not done.
    expect(await kickAllParticipants(env, 'm-1', answering(401, {}).doFetch)).toMatchObject({ ok: false, status: 401, code: 'client_error' });
    expect(await kickAllParticipants(env, 'm-1', answering(403, {}).doFetch)).toMatchObject({ ok: false, status: 403, code: 'client_error' });
    expect(await kickAllParticipants(env, 'm-1', answering(500, {}).doFetch)).toMatchObject({ ok: false, code: 'server_error' });
    expect(await kickAllParticipants(env, 'm-1', answering(429, {}, { 'retry-after': '45' }).doFetch)).toEqual({ ok: false, status: 429, code: 'rate_limited', retryAfterSeconds: 45 });
    const { seen: none, doFetch: never } = answering(200, {});
    expect((await kickAllParticipants(env, 'm 1', never)).code).toBe('client_error');
    expect(none).toHaveLength(0);
  });

  it('ends a meeting with PATCH {status: INACTIVE}; a meeting the provider forgot counts as ended', async () => {
    const { seen, doFetch } = answering(200, { success: true, data: { id: 'm-1', status: 'INACTIVE' } });
    expect((await setMeetingInactive(env, 'm-1', doFetch)).ok).toBe(true);
    expect(seen[0].url).toBe(`${BASE}/meetings/m-1`);
    expect(seen[0].init.method).toBe('PATCH');
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ status: 'INACTIVE' });
    expect((await setMeetingInactive(env, 'm-1', answering(404, { success: false }).doFetch)).ok).toBe(true);
    expect((await setMeetingInactive(env, 'm-1', answering(500, {}).doFetch)).ok).toBe(false);
  });

  it('never puts an id it did not issue into a URL, and makes no call without the configuration', async () => {
    const { seen, doFetch } = answering(200, {});
    expect((await addParticipant(env, 'm-1/../other', { name: 'x', presetName: 'client', customParticipantId: 'c' }, doFetch)).code).toBe('client_error');
    expect((await setMeetingInactive(env, 'm 1', doFetch)).code).toBe('client_error');
    expect((await createMeeting({ ...env, REALTIMEKIT_API_TOKEN: undefined }, 'x', doFetch)).code).toBe('unconfigured');
    expect((await createMeeting({ ...env, REALTIMEKIT_APP_ID: '' }, 'x', doFetch)).code).toBe('unconfigured');
    expect(providerBaseUrl({ ...env, REALTIMEKIT_APP_ID: 'bad/app' })).toBeNull();
    expect(seen).toHaveLength(0);
  });
});

describe('the failures', () => {
  it('maps 429 to rate_limited with the provider’s Retry-After', async () => {
    const result = await createMeeting(env, 'x', answering(429, { errors: [{ message: 'slow down' }] }, { 'retry-after': '120' }).doFetch);
    expect(result).toEqual({ ok: false, status: 429, code: 'rate_limited', retryAfterSeconds: 120 });
    expect((await createMeeting(env, 'x', answering(429, {}).doFetch)).retryAfterSeconds).toBe(60);
  });

  it('maps 5xx to server_error, other 4xx to client_error, a 2xx without the fields to bad_response', async () => {
    expect((await createMeeting(env, 'x', answering(503, 'upstream').doFetch)).code).toBe('server_error');
    expect((await createMeeting(env, 'x', answering(400, { errors: [{ code: 1002 }] }).doFetch)).code).toBe('client_error');
    expect((await createMeeting(env, 'x', answering(200, { success: true, data: { title: 'no id' } }).doFetch)).code).toBe('bad_response');
    expect((await addParticipant(env, 'm-1', { name: 'x', presetName: 'client', customParticipantId: 'c' }, answering(200, { data: { id: 'p-1' } }).doFetch)).code).toBe('bad_response');
    expect((await createMeeting(env, 'x', answering(200, 'not json').doFetch)).code).toBe('bad_response');
  });

  it('maps a timed-out fetch to timeout and any other throw to network, with status 0', async () => {
    const timedOut = vi.fn(async () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }); }) as unknown as typeof fetch;
    expect(await createMeeting(env, 'x', timedOut)).toEqual({ ok: false, status: 0, code: 'timeout' });
    const down = vi.fn(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    expect(await createMeeting(env, 'x', down)).toEqual({ ok: false, status: 0, code: 'network' });
    expect(PROVIDER_TIMEOUT_MS).toBe(10_000);
  });

  it('carries no answer body out of a failure, and no token out of an error', async () => {
    const secret = 'THIS-BODY-ECHOES-OUR-REQUEST-name=Ana';
    for (const status of [400, 403, 429, 500]) {
      const result = await createMeeting(env, 'x', answering(status, { errors: [{ message: secret }] }).doFetch);
      expect(JSON.stringify(result)).not.toContain(secret);
      expect(result).not.toHaveProperty('data');
    }
    const partial = await addParticipant(env, 'm-1', { name: 'x', presetName: 'client', customParticipantId: 'c' }, answering(200, { data: { token: 'tok-without-id' } }).doFetch);
    expect(JSON.stringify(partial)).not.toContain('tok-without-id');
  });
});

describe('parseRetryAfter', () => {
  const NOW = Date.parse('2026-10-15T12:00:00Z');
  it('reads seconds, an HTTP date, and falls back to 60 — always within [1, 3600]', () => {
    expect(parseRetryAfter('30', NOW)).toBe(30);
    expect(parseRetryAfter(' 7 ', NOW)).toBe(7);
    expect(parseRetryAfter('0', NOW)).toBe(1);
    expect(parseRetryAfter('99999', NOW)).toBe(3600);
    expect(parseRetryAfter('Thu, 15 Oct 2026 12:02:00 GMT', NOW)).toBe(120);
    expect(parseRetryAfter('Thu, 15 Oct 2026 11:00:00 GMT', NOW)).toBe(1);
    expect(parseRetryAfter(null, NOW)).toBe(60);
    expect(parseRetryAfter('soon', NOW)).toBe(60);
  });
});
