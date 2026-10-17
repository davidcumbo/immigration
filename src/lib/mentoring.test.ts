import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

// The data layer reaches the auth context and the Supabase client only to read the session;
// neither is what these tests are about.
vi.mock('./AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('./supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'session-token' } } }) } },
}));

import {
  FRESH_READY_GRACE_MS, LEAVE_GRACE_MS, LEAVE_WARNING_MS, MAX_PREPARING_ATTEMPTS, MAX_TOO_EARLY_ATTEMPTS, MAX_TIMER_MS, RETRY_JITTER_MS,
  TOO_EARLY_BACKOFF_MS, clampTimer, clearMentoringJoins, deviceErrorClearedBy, forgetJoin, formatSessionTime, isInAppBrowser, leaveSchedule,
  mapDeviceError, nextJoinAttempt, nextPhaseChangeAt, noteServerClock, recallJoin, rememberJoin, resetServerClockForTests, serverNow,
  serverOffset, sessionPhase,
} from './mentoring';
import { localeTag } from './i18n/language';
import { WorkerApiError, mentoringApi, mentoringJoinFailure } from './socialApi';
import { RTK_PLATFORM_TOKENS, shade } from '../components/mentoring/rtkTheme';

const T0 = Date.parse('2026-10-15T14:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

/** A session booked for T0, an hour long: the window opens ten minutes before and closes fifteen after. */
const session = (status: string | null = null) => ({
  bookingId: '0b8c3a52-1111-4c4c-9a9a-123456789abc',
  role: 'client' as const,
  startsAt: iso(T0),
  endsAt: iso(T0 + 60 * MIN),
  joinOpensAt: iso(T0 - 10 * MIN),
  status,
  counterpartName: 'Ana',
});

/** A ready answer for the session above. */
const join = () => ({ authToken: 'jwt', role: 'client' as const, startsAt: iso(T0), endsAt: iso(T0 + 60 * MIN), leaveAt: iso(T0 + 75 * MIN), meetingId: 'm1' });

afterEach(() => {
  resetServerClockForTests();
  clearMentoringJoins();
  vi.useRealTimers();
});

describe('session phases (server-corrected clock, display only)', () => {
  it('is a line before the window, the button inside it, "ended" fifteen minutes after the end', () => {
    expect(sessionPhase(session(), T0 - 11 * MIN)).toBe('upcoming');
    expect(sessionPhase(session(), T0 - 10 * MIN)).toBe('open');
    expect(sessionPhase(session(), T0 + 30 * MIN)).toBe('open');
    // Still open through the grace the server also allows (ends_at + 15 min).
    expect(sessionPhase(session(), T0 + 60 * MIN + LEAVE_GRACE_MS - 1)).toBe('open');
    expect(sessionPhase(session(), T0 + 60 * MIN + LEAVE_GRACE_MS)).toBe('ended');
  });

  it('is ended as soon as the row is closed, and hidden without a session or with broken times', () => {
    expect(sessionPhase(session('closed'), T0)).toBe('ended');
    expect(sessionPhase(undefined, T0)).toBe('hidden');
    expect(sessionPhase({ ...session(), joinOpensAt: 'not a date' }, T0)).toBe('hidden');
  });

  it('knows when it will change next, so a button sets one timer instead of ticking', () => {
    expect(nextPhaseChangeAt(session(), T0 - 20 * MIN)).toBe(T0 - 10 * MIN);
    expect(nextPhaseChangeAt(session(), T0)).toBe(T0 + 60 * MIN + LEAVE_GRACE_MS);
    expect(nextPhaseChangeAt(session(), T0 + 2 * 60 * MIN)).toBeNull();
    expect(nextPhaseChangeAt(undefined, T0)).toBeNull();
  });

  it('reads the server clock by default: a device ten minutes slow still shows the button when the server says the window is open', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(T0 - 20 * MIN));
    expect(sessionPhase(session())).toBe('upcoming');
    noteServerClock(iso(T0 - 9 * MIN));
    expect(sessionPhase(session())).toBe('open');
  });
});

describe('the server clock', () => {
  it('learns the offset from a `now` stamp and reads every clock through it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(T0));
    expect(serverOffset()).toBe(0);
    expect(serverNow()).toBe(T0);
    // The device is seven and a half minutes fast.
    noteServerClock(iso(T0 - 7.5 * MIN));
    expect(serverOffset()).toBe(-7.5 * MIN);
    expect(serverNow()).toBe(T0 - 7.5 * MIN);
  });

  it('keeps the last reading through an answer without a stamp, or with one it cannot read', () => {
    noteServerClock(iso(T0 + 5 * MIN), T0);
    expect(serverOffset()).toBe(5 * MIN);
    noteServerClock(undefined, T0);
    noteServerClock('garbage', T0);
    noteServerClock(12345, T0);
    expect(serverOffset()).toBe(5 * MIN);
  });

  it('clamps a timer to what setTimeout can hold, and never below zero', () => {
    expect(clampTimer(-5)).toBe(0);
    expect(clampTimer(1500)).toBe(1500);
    expect(clampTimer(MAX_TIMER_MS + 1)).toBe(MAX_TIMER_MS);
  });
});

describe('formatSessionTime', () => {
  it('prints the clock with the zone name, in the viewer zone', () => {
    const text = formatSessionTime(iso(T0), 'en-GB', { now: T0 - 5 * MIN, timeZone: 'UTC' });
    expect(text).toContain('14:00');
    expect(text).toContain('UTC');
    expect(formatSessionTime(iso(T0), 'en-GB', { now: T0, timeZone: 'America/Sao_Paulo' })).toContain('11:00');
  });

  it('adds the day when the session is not today, and survives a bad input', () => {
    const tomorrow = formatSessionTime(iso(T0 + 24 * 60 * MIN), 'en-GB', { now: T0, timeZone: 'UTC' });
    expect(tomorrow).toContain('16');
    expect(tomorrow).toContain('14:00');
    expect(formatSessionTime(iso(T0), 'en-GB', { now: T0, timeZone: 'UTC' })).not.toContain('15 ');
    expect(formatSessionTime('garbage', 'pt-PT')).toBe('');
  });

  it('takes its locale from the one BCP-47 map in language.ts', () => {
    expect(localeTag('pt')).toBe('pt-PT');
    expect(localeTag('en')).toBe('en-GB');
    expect(localeTag('xx')).toBe('en-GB');
    for (const file of ['src/lib/mentoring.ts', 'src/components/mentoring/JoinSessionButton.tsx', 'src/pages/MentoringCallPage.tsx']) {
      expect(readSource(file), `${file} keeps its own locale map`).not.toContain("'pt-PT'");
    }
  });
});

describe('nextJoinAttempt: the automatic retries after 425 and 503', () => {
  const tooEarly = (joinOpensAt: string | null) => ({ kind: 'tooEarly' as const, joinOpensAt });
  const preparing = (retryAfterSeconds: number) => ({ kind: 'preparing' as const, retryAfterSeconds });

  it('waits for the opening moment plus up to thirty seconds of jitter when it is far', () => {
    expect(nextJoinAttempt(tooEarly(iso(T0 + 50 * MIN)), 0, T0, () => 0)).toEqual({ reason: 'tooEarly', delayMs: 50 * MIN });
    expect(nextJoinAttempt(tooEarly(iso(T0 + 50 * MIN)), 0, T0, () => 0.5)).toEqual({ reason: 'tooEarly', delayMs: 50 * MIN + RETRY_JITTER_MS / 2 });
  });

  it('a device clock ahead of the server — the opening already "past" — is floored, backed off and capped, never a tight loop', () => {
    // The device believes the window opened a minute ago; the server keeps answering 425.
    const past = tooEarly(iso(T0 - MIN));
    expect(nextJoinAttempt(past, 0, T0, () => 0)?.delayMs).toBe(TOO_EARLY_BACKOFF_MS[0]);
    expect(nextJoinAttempt(past, 1, T0, () => 0)?.delayMs).toBe(TOO_EARLY_BACKOFF_MS[1]);
    expect(nextJoinAttempt(past, 2, T0, () => 0)?.delayMs).toBe(TOO_EARLY_BACKOFF_MS[2]);
    expect(nextJoinAttempt(past, 7, T0, () => 0)?.delayMs).toBe(TOO_EARLY_BACKOFF_MS[2]);
    expect(TOO_EARLY_BACKOFF_MS[0]).toBe(20_000);
    // Ten automatic attempts, then the person's Retry: within the join route's thirty per ten minutes.
    expect(nextJoinAttempt(past, MAX_TOO_EARLY_ATTEMPTS - 1, T0, () => 0)?.delayMs).not.toBeNull();
    expect(nextJoinAttempt(past, MAX_TOO_EARLY_ATTEMPTS, T0, () => 0)).toEqual({ reason: 'tooEarly', delayMs: null });
    expect(MAX_TOO_EARLY_ATTEMPTS).toBeLessThan(30);
    // Without an opening moment at all: the floor alone.
    expect(nextJoinAttempt(tooEarly(null), 0, T0, () => 0)?.delayMs).toBe(TOO_EARLY_BACKOFF_MS[0]);
  });

  it('decides by the server-corrected clock, so the fast device asks once at the real opening instead of looping', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(T0));
    // The server's stamp says the device is seven and a half minutes fast; the window opens a
    // device-minute ago, which is six and a half server-minutes away.
    noteServerClock(iso(T0 - 7.5 * MIN));
    expect(nextJoinAttempt(tooEarly(iso(T0 - MIN)), 0, undefined, () => 0)).toEqual({ reason: 'tooEarly', delayMs: 6.5 * MIN });
  });

  it('a 503 PREPARING waits the Retry-After, a second at least, up to the cap', () => {
    expect(nextJoinAttempt(preparing(3), 0, T0)).toEqual({ reason: 'preparing', delayMs: 3000 });
    expect(nextJoinAttempt(preparing(0), 4, T0)).toEqual({ reason: 'preparing', delayMs: 1000 });
    expect(nextJoinAttempt(preparing(3), MAX_PREPARING_ATTEMPTS, T0)).toEqual({ reason: 'preparing', delayMs: null });
  });

  it('every other answer is final', () => {
    expect(nextJoinAttempt({ kind: 'ready', ...join() }, 0, T0)).toBeNull();
    expect(nextJoinAttempt({ kind: 'ended' }, 0, T0)).toBeNull();
    expect(nextJoinAttempt({ kind: 'error', reason: 'network', status: null }, 0, T0)).toBeNull();
  });
});

describe('leaveSchedule: out by itself at leaveAt', () => {
  it('warns five minutes before leaveAt and leaves at it', () => {
    expect(leaveSchedule(iso(T0 + 75 * MIN), T0, T0)).toEqual({ warnInMs: 75 * MIN - LEAVE_WARNING_MS, leaveInMs: 75 * MIN });
  });

  it('warns at once when less than five minutes remain', () => {
    expect(leaveSchedule(iso(T0 + 2 * MIN), T0 - 60 * MIN, T0)).toEqual({ warnInMs: 0, leaveInMs: 2 * MIN });
  });

  it('honours a fresh ready for thirty seconds even when leaveAt reads as past — the server opened the window, not the device', () => {
    // The device is ahead: by its clock the session ended a minute ago, yet the server just said ready.
    expect(leaveSchedule(iso(T0 - MIN), T0, T0)).toEqual({ warnInMs: 0, leaveInMs: FRESH_READY_GRACE_MS });
    expect(leaveSchedule(iso(T0 - MIN), T0, T0 + 10_000)).toEqual({ warnInMs: 0, leaveInMs: FRESH_READY_GRACE_MS - 10_000 });
    // An old ready answer gets no such grace.
    expect(leaveSchedule(iso(T0 - MIN), T0 - 60 * MIN, T0)).toEqual({ warnInMs: 0, leaveInMs: 0 });
  });

  it('reads the server clock by default, and sets nothing on an unreadable leaveAt', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(T0));
    noteServerClock(iso(T0 + 70 * MIN));
    expect(leaveSchedule(iso(T0 + 75 * MIN), T0 + 70 * MIN)).toEqual({ warnInMs: 0, leaveInMs: 5 * MIN });
    expect(leaveSchedule('garbage', T0)).toBeNull();
  });
});

describe('the token store (memory only, per account)', () => {
  beforeEach(() => clearMentoringJoins());

  it('hands the same answer back before leaveAt and forgets it after', () => {
    rememberJoin(USER_A, 'b1', join(), T0);
    expect(recallJoin(USER_A, 'b1', T0)).toEqual(join());
    expect(recallJoin(USER_A, 'b1', T0 + 75 * MIN - 1)).toEqual(join());
    expect(recallJoin(USER_A, 'b1', T0 + 75 * MIN)).toBeNull();
    // Evicted on the way out, not only hidden.
    expect(recallJoin(USER_A, 'b1', T0)).toBeNull();
    expect(recallJoin(USER_A, 'unknown', T0)).toBeNull();
  });

  it('is the signed-in person\'s own: another account on the same device gets nothing for the same booking', () => {
    rememberJoin(USER_A, 'b1', join(), T0);
    expect(recallJoin(USER_B, 'b1', T0)).toBeNull();
    expect(recallJoin(USER_A, 'b1', T0)).toEqual(join());
  });

  it('keeps nothing without a signed-in owner to key it by', () => {
    rememberJoin('', 'b1', join(), T0);
    expect(recallJoin('', 'b1', T0)).toBeNull();
    expect(recallJoin(USER_A, 'b1', T0)).toBeNull();
  });

  it('forgets one booking on request, and everything on sign-out', () => {
    rememberJoin(USER_A, 'b1', join(), T0);
    rememberJoin(USER_A, 'b2', join(), T0);
    forgetJoin(USER_A, 'b1');
    expect(recallJoin(USER_A, 'b1', T0)).toBeNull();
    expect(recallJoin(USER_A, 'b2', T0)).toEqual(join());
    clearMentoringJoins();
    expect(recallJoin(USER_A, 'b2', T0)).toBeNull();
  });

  it('sweeps answers past their leaveAt on the way in', () => {
    rememberJoin(USER_A, 'b1', { ...join(), leaveAt: iso(T0 + MIN) }, T0);
    rememberJoin(USER_B, 'b2', join(), T0 + 2 * MIN);
    // Gone even when asked with a clock from before its leaveAt: swept, not merely hidden.
    expect(recallJoin(USER_A, 'b1', T0)).toBeNull();
    expect(recallJoin(USER_B, 'b2', T0)).toEqual(join());
  });

  it('expires by the server clock, not the device', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(T0));
    rememberJoin(USER_A, 'b1', join());
    expect(recallJoin(USER_A, 'b1')).toEqual(join());
    // The device is eighty minutes behind the server: leaveAt (T0 + 75 min) has passed there.
    noteServerClock(iso(T0 + 80 * MIN));
    expect(recallJoin(USER_A, 'b1')).toBeNull();
  });

  it('never reaches React Query or storage: the module holds a plain Map', () => {
    const source = readSource('src/lib/mentoring.ts');
    expect(source).toContain('const joins = new Map<string, StoredJoin>()');
    expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB|setQueryData/);
  });

  it('is dropped where AuthContext purges per-user caches, beside the Shorts token cache — on sign-out and on an account switch', () => {
    const auth = readSource('src/lib/AuthContext.tsx');
    expect(auth).toContain("import { clearMentoringJoins } from './mentoring';");
    // Both purge sites: the onAuthStateChange branch (with its comment in between) and signOut().
    expect(auth.match(/clearPlaybackTokenCache\(\);(?:\s*\/\/[^\n]*)*\s*clearMentoringJoins\(\);/g)).toHaveLength(2);
  });

  it('the call page remembers and recalls by the signed-in person, and forgets a spent token', () => {
    const page = readSource('src/pages/MentoringCallPage.tsx');
    expect(page).toContain('recallJoin(userId, bookingId)');
    expect(page).toContain('rememberJoin(userId, bookingId, join)');
    expect(page.match(/forgetJoin\(userId, bookingId\)/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe('mapDeviceError', () => {
  it('names what the person can do, from DOMException names and the kit words alike', () => {
    expect(mapDeviceError({ name: 'NotAllowedError', message: 'Permission denied' })).toBe('mentoringErrPermissionDenied');
    expect(mapDeviceError('SYSTEM_DENIED')).toBe('mentoringErrPermissionDenied');
    expect(mapDeviceError({ name: 'NotFoundError' })).toBe('mentoringErrNoDevice');
    expect(mapDeviceError('NO_DEVICES_AVAILABLE')).toBe('mentoringErrNoDevice');
    expect(mapDeviceError({ name: 'NotReadableError' })).toBe('mentoringErrDeviceBusy');
    expect(mapDeviceError('COULD_NOT_START')).toBe('mentoringErrDeviceBusy');
    expect(mapDeviceError({ name: 'TypeError', message: 'getUserMedia requires a secure context' })).toBe('mentoringErrInsecure');
    expect(mapDeviceError(new Error('boom'))).toBe('mentoringErrMedia');
    expect(mapDeviceError(null)).toBe('mentoringErrMedia');
  });

  it('an insecure context wins over whatever the error says', () => {
    expect(mapDeviceError({ name: 'NotAllowedError' }, { secureContext: false })).toBe('mentoringErrInsecure');
    expect(mapDeviceError({ name: 'NotAllowedError' }, { secureContext: true })).toBe('mentoringErrPermissionDenied');
  });

  it('a granted device clears the notice it answers: the camera for a camera-only one, either for the rest, screen sharing never', () => {
    expect(deviceErrorClearedBy('mentoringErrCameraBlocked', 'video')).toBe(true);
    expect(deviceErrorClearedBy('mentoringErrCameraBlocked', 'audio')).toBe(false);
    expect(deviceErrorClearedBy('mentoringErrNoCamera', 'audio')).toBe(false);
    expect(deviceErrorClearedBy('mentoringErrPermissionDenied', 'audio')).toBe(true);
    expect(deviceErrorClearedBy('mentoringErrPermissionDenied', 'video')).toBe(true);
    expect(deviceErrorClearedBy('mentoringErrPermissionDenied', 'screenshare')).toBe(false);
  });

  it('the call page ignores a cancelled screen-share picker and listens for the grant', () => {
    const page = readSource('src/pages/MentoringCallPage.tsx');
    expect(page).toContain("if (kind === 'screenshare') return;");
    expect(page).toContain("self.on('mediaPermissionUpdate', onMediaUpdate)");
    // A blocked camera beside a working microphone is a call with the microphone, not a refusal.
    expect(page).toContain("'mentoringErrCameraBlocked'");
  });

  it('recognises an in-app web view and leaves real browsers alone', () => {
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UD1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/450.0;]')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36')).toBe(false);
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')).toBe(false);
  });
});

describe('mentoringApi.join reads the contract by status', () => {
  const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } }));

  afterEach(() => vi.unstubAllGlobals());

  it('200 is ready, with the token and the times', async () => {
    vi.stubGlobal('fetch', answer(200, { authToken: 'jwt', role: 'mentor', startsAt: iso(T0), endsAt: iso(T0 + 60 * MIN), leaveAt: iso(T0 + 75 * MIN), meetingId: 'm1' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'ready', authToken: 'jwt', role: 'mentor', startsAt: iso(T0), endsAt: iso(T0 + 60 * MIN), leaveAt: iso(T0 + 75 * MIN), meetingId: 'm1' });
  });

  it('carries the server clock stamp of a 200 and of a refusal alike', async () => {
    vi.stubGlobal('fetch', answer(200, { authToken: 'jwt', role: 'mentor', startsAt: iso(T0), endsAt: iso(T0 + 60 * MIN), leaveAt: iso(T0 + 75 * MIN), meetingId: 'm1', now: iso(T0 + 1000) }));
    expect(await mentoringApi.join('b1')).toMatchObject({ kind: 'ready', serverNow: iso(T0 + 1000) });
    vi.stubGlobal('fetch', answer(425, { error: 'TOO_EARLY', code: 'TOO_EARLY', joinOpensAt: iso(T0 - 10 * MIN), now: iso(T0 - 20 * MIN) }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'tooEarly', joinOpensAt: iso(T0 - 10 * MIN), serverNow: iso(T0 - 20 * MIN) });
    // Read as data: a stamp that is not a string is no stamp.
    vi.stubGlobal('fetch', answer(410, { error: 'ENDED', code: 'ENDED', now: 12345 }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'ended' });
  });

  it('a 200 without a token is a server fault, never half a join', async () => {
    vi.stubGlobal('fetch', answer(200, { role: 'mentor' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'error', reason: 'server', status: 200 });
  });

  it('425 too early carries joinOpensAt; 410, 409 and 404 are their own kinds; 404 MENTORING_OFF is off', async () => {
    vi.stubGlobal('fetch', answer(425, { error: 'TOO_EARLY', code: 'TOO_EARLY', joinOpensAt: iso(T0 - 10 * MIN) }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'tooEarly', joinOpensAt: iso(T0 - 10 * MIN) });
    vi.stubGlobal('fetch', answer(410, { error: 'ENDED', code: 'ENDED' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'ended' });
    vi.stubGlobal('fetch', answer(409, { error: 'NOT_APPROVED', code: 'NOT_APPROVED' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'notApproved' });
    vi.stubGlobal('fetch', answer(404, { error: 'UNAVAILABLE', code: 'UNAVAILABLE' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'unavailable' });
    vi.stubGlobal('fetch', answer(404, { error: 'MENTORING_OFF', code: 'MENTORING_OFF' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'off' });
  });

  it('503 PREPARING keeps the Retry-After; another 503 is a server error', async () => {
    vi.stubGlobal('fetch', answer(503, { error: 'PREPARING', code: 'PREPARING', retryAfterSeconds: 3 }, { 'Retry-After': '3' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'preparing', retryAfterSeconds: 3 });
    // The header alone is enough when the body says nothing.
    vi.stubGlobal('fetch', answer(503, { error: 'PREPARING', code: 'PREPARING' }, { 'Retry-After': '7' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'preparing', retryAfterSeconds: 7 });
    vi.stubGlobal('fetch', answer(503, { error: 'Video mentoring is temporarily unavailable.', code: 'SERVER_ERROR', retryAfterSeconds: 15 }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'error', reason: 'server', status: 503, retryAfterSeconds: 15 });
  });

  it('503 PREPARING by the contract body alone — {error: "PREPARING"}, no code, only the Retry-After header', async () => {
    vi.stubGlobal('fetch', answer(503, { error: 'PREPARING' }, { 'Retry-After': '7' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'preparing', retryAfterSeconds: 7 });
    // And with neither a code nor a header: the default three seconds.
    vi.stubGlobal('fetch', answer(503, { error: 'PREPARING' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'preparing', retryAfterSeconds: 3 });
  });

  it('401, 423, 429 and 400 are errors with a reason; no network at all is "network"', async () => {
    vi.stubGlobal('fetch', answer(401, { error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'error', reason: 'unauthorized', status: 401 });
    vi.stubGlobal('fetch', answer(423, { error: 'Conta bloqueada', code: 'FORBIDDEN' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'error', reason: 'locked', status: 423 });
    vi.stubGlobal('fetch', answer(429, { error: 'Too many requests.', code: 'RATE_LIMITED', retryAfterSeconds: 600 }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'error', reason: 'rateLimited', status: 429, retryAfterSeconds: 600 });
    vi.stubGlobal('fetch', answer(400, { error: 'Invalid booking id.', code: 'INVALID_INPUT' }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'error', reason: 'invalid', status: 400 });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await mentoringApi.join('b1')).toEqual({ kind: 'error', reason: 'network', status: null });
    expect(mentoringJoinFailure(new WorkerApiError('x', 418, 'SERVER_ERROR'))).toEqual({ kind: 'error', reason: 'server', status: 418, retryAfterSeconds: undefined });
  });

  it('sends the booking id as the body, with the session as bearer', async () => {
    const fetchMock = answer(410, { error: 'ENDED', code: 'ENDED' });
    vi.stubGlobal('fetch', fetchMock);
    await mentoringApi.join('0b8c3a52-1111-4c4c-9a9a-123456789abc');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/mentoring/join');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(JSON.stringify({ bookingId: '0b8c3a52-1111-4c4c-9a9a-123456789abc' }));
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer session-token');
  });
});

describe('the kit theme is the platform palette', () => {
  const hexes = (value: unknown): string[] => {
    if (typeof value === 'string') return /^#[0-9a-f]{6}$/i.test(value) ? [value] : [];
    if (value && typeof value === 'object') return Object.values(value).flatMap(hexes);
    return [];
  };
  const isReddish = (hex: string) => {
    const r = Number.parseInt(hex.slice(1, 3), 16);
    const g = Number.parseInt(hex.slice(3, 5), 16);
    const b = Number.parseInt(hex.slice(5, 7), 16);
    return r > 120 && r > g + 60 && r > b + 60;
  };

  it('uses the brand blues with black type on them, the black canvas and the grey danger — no red fill anywhere', () => {
    const colors = RTK_PLATFORM_TOKENS.colors!;
    expect(colors.brand).toMatchObject({ 500: '#1d9bf0', 600: '#1a8cd8' });
    expect(colors['text-on-brand']).toBe('#000000');
    expect(colors.text).toBe('#ffffff');
    expect(colors.background).toEqual({ 1000: '#000000', 900: '#0A0A0B', 800: '#131315', 700: '#34353A', 600: '#34353A' });
    expect(colors.danger).toBe('#818384');
    expect(colors.warning).toBe('#818384');
    expect(colors.success).toBe('#1d9bf0');
    const all = hexes(RTK_PLATFORM_TOKENS);
    expect(all.length).toBeGreaterThan(10);
    expect(all.filter(isReddish)).toEqual([]);
  });

  it('derives the other brand shades from the two given, lighter above 500 and darker below 600', () => {
    expect(shade('#1d9bf0', 0)).toBe('#1d9bf0');
    expect(shade('#000000', 1)).toBe('#ffffff');
    expect(shade('#ffffff', -1)).toBe('#000000');
    const brand = RTK_PLATFORM_TOKENS.colors!.brand!;
    const lum = (hex: string) => Number.parseInt(hex.slice(1, 3), 16) + Number.parseInt(hex.slice(3, 5), 16) + Number.parseInt(hex.slice(5, 7), 16);
    expect(lum(brand[300]!)).toBeGreaterThan(lum(brand[400]!));
    expect(lum(brand[400]!)).toBeGreaterThan(lum(brand[500]!));
    expect(lum(brand[600]!)).toBeGreaterThan(lum(brand[700]!));
  });
});

describe('the SDK stays in one lazy chunk', () => {
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, out);
      else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts')) out.push(full);
    }
    return out;
  };

  it('only MentoringCallPage.tsx imports @cloudflare/realtimekit', () => {
    const importers = walk(path.join(process.cwd(), 'src'))
      .filter((file) => /from ['"]@cloudflare\/realtimekit/.test(readSource(file)))
      .map((file) => path.relative(process.cwd(), file).split(path.sep).join('/'));
    expect(importers).toEqual(['src/pages/MentoringCallPage.tsx']);
  });

  it('is reached through a lazy route and no manual chunk', () => {
    const app = readSource('src/App.tsx');
    expect(app).toMatch(/const MentoringCallPage = lazy\(\(\) => import\('\.\/pages\/MentoringCallPage'\)/);
    expect(app).toContain('<Route path="/session/:bookingId"');
    const vite = readSource('vite.config.ts');
    expect(vite).not.toContain('realtimekit');
  });

  it('the call page holds the counted scroll lock and never writes overflow itself', () => {
    const page = readSource('src/pages/MentoringCallPage.tsx');
    expect(page).toContain("useScrollLock(true, 'mentoring-call')");
    expect(page).not.toContain('style.overflow');
    expect(page).not.toContain('dangerouslySetInnerHTML');
  });

  it('the call page paints errors with the token on a dark host, never a named colour', () => {
    const page = readSource('src/pages/MentoringCallPage.tsx');
    expect(page).toContain('data-liquid="dark"');
    expect(page).toContain('text-error');
    expect(page).toContain('border-error');
    expect(page).not.toContain('theme-error-on-dark');
    // The rule the host relies on, in surface.css.
    expect(readSource('src/components/ui/surface.css')).toContain('[data-liquid="dark"]) { --color-error: var(--theme-error-on-dark); }');
  });

  it('the Join button is the X blue with black, bold type', () => {
    const button = readSource('src/components/mentoring/JoinSessionButton.tsx');
    expect(button).toContain('bg-[#1d9bf0]');
    expect(button).toContain('hover:bg-[#1a8cd8]');
    expect(button).toContain('text-black');
    expect(button).toContain('font-bold');
    expect(button).not.toMatch(/ui-pill--primary|ui-control--primary|text-white/);
  });

  it('the time zone card\'s Save is black bold lettering on the blue, like every button on the accent', () => {
    const card = readSource('src/components/mentoring/TimezoneCard.tsx');
    expect(card).toMatch(/variant="primary" className="!font-bold !text-black"/);
  });
});
