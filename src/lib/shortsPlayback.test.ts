/**
 * Shorts — playback authorization on the client.
 *
 * These cover the bug this file was written for: a Short played once, then would not play
 * again. The authorization is short-lived by design, so everything here is about treating
 * an aged-out token as something to RENEW rather than as a missing video — and, since
 * 2026-10-15, about judging "aged out" by the time elapsed on THIS device, never by the
 * device's clock against the server's `exp`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHORTS_PLAYBACK } from './shortsConfig';
import { supabase } from './supabase';
import {
  ShortsPlaybackTokenError,
  classifyShortMediaFailure,
  clearPlaybackTokenCache,
  fetchPlaybackTokenBatch,
  fetchPlaybackTokens,
  invalidatePlaybackToken,
  isPlaybackTokenUsable,
  primePlaybackTokens,
  recordShortEngagement,
  resetWorkerCapabilitiesForTests,
  shortMediaUrl,
} from './shortsClient';
import { resetEngagementPipeline } from './engagementPipeline';

vi.mock('./supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'jwt' } } }) } },
}));

const SHORT_A = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const SHORT_B = '11111111-2222-3333-4444-555555555555';
const SHORT_C = '22222222-3333-4444-5555-666666666666';
const VIDEO_KEY = `shorts/final/${SHORT_A}/video.mp4`;
const POSTER_KEY = `shorts/thumbnails/${SHORT_A}/poster.webp`;
const MARGIN = SHORTS_PLAYBACK.tokenSafetyMarginSeconds;

const nowSeconds = () => Math.floor(Date.now() / 1000);
/** A token as the feed holds it: stamped on receipt, usable for `seconds` more of local time. */
const tokenUsableFor = (seconds: number) => ({
  exp: nowSeconds() + seconds + MARGIN,
  sig: 'abc123',
  usableUntilMs: Date.now() + seconds * 1000,
});
const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const serverToken = (sig = 'abc123') => ({ exp: nowSeconds() + 1800, sig });
const stubMint = (body: unknown, status = 200, headers: Record<string, string> = {}) => {
  const spy = vi.fn(async () => jsonResponse(body, status, headers));
  vi.stubGlobal('fetch', spy);
  return spy;
};

const nativeTimeout = AbortSignal.timeout;
/** The helper's own timer runs on the (fakeable) global clock; the native signal does not. */
function withoutNativeTimeoutSignal() {
  Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true, writable: true });
}
/** A fetch that answers only by rejecting when its signal aborts. */
const hangingFetch = () => vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => {
  init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Object.defineProperty(AbortSignal, 'timeout', { value: nativeTimeout, configurable: true, writable: true });
  // Tokens are cached at module scope and shared by every surface, so one test's mint
  // would otherwise answer the next test's request without any network call at all.
  clearPlaybackTokenCache();
});

describe('isPlaybackTokenUsable', () => {
  it('accepts a token whose stamp is still ahead', () => {
    expect(isPlaybackTokenUsable(tokenUsableFor(1680))).toBe(true);
  });

  it('rejects a token whose stamp has passed', () => {
    expect(isPlaybackTokenUsable(tokenUsableFor(-1))).toBe(false);
  });

  it('reads the stamp only — a far-future exp with no stamp is not a usable token', () => {
    // The whole point of the stamp: `exp` is the server's clock, and judging it against the
    // device's showed a phone half an hour ahead black cards on every Short, for ever.
    expect(isPlaybackTokenUsable({ exp: nowSeconds() + 999_999, sig: 'abc' } as never)).toBe(false);
  });

  it('treats a missing or malformed token as unusable rather than throwing', () => {
    expect(isPlaybackTokenUsable(undefined)).toBe(false);
    expect(isPlaybackTokenUsable(null)).toBe(false);
    expect(isPlaybackTokenUsable({ ...tokenUsableFor(1680), sig: '' })).toBe(false);
    expect(isPlaybackTokenUsable({ ...tokenUsableFor(1680), exp: NaN })).toBe(false);
  });

  it('for a poster, a live poster pair is enough even after the playback pair is spent', () => {
    const token = { ...tokenUsableFor(-1), p_exp: nowSeconds() + 86400, p_sig: 'poster', posterUsableUntilMs: Date.now() + 86_000_000 };
    expect(isPlaybackTokenUsable(token, 'poster')).toBe(true);
    expect(isPlaybackTokenUsable(token, 'playback')).toBe(false);
    // And without a poster pair the playback stamp decides for the poster too.
    expect(isPlaybackTokenUsable(tokenUsableFor(-1), 'poster')).toBe(false);
    expect(isPlaybackTokenUsable(tokenUsableFor(10), 'poster')).toBe(true);
  });
});

describe('shortMediaUrl', () => {
  it('builds a stable gateway URL and never a presigned storage URL', () => {
    const token = tokenUsableFor(1680);
    const url = shortMediaUrl(SHORT_A, VIDEO_KEY, token);
    expect(url).toBe(`/shorts-media/${SHORT_A}/video.mp4?exp=${token.exp}&sig=abc123`);
    // The R2 key never leaves the server, and nothing here resembles an S3 presign.
    expect(url).not.toContain('shorts/final');
    expect(url).not.toContain('X-Amz-Signature');
    expect(url).not.toMatch(/^https?:\/\//);
  });

  it('scopes the URL to its own short, so A authorization cannot address B', () => {
    const url = shortMediaUrl(SHORT_A, VIDEO_KEY, tokenUsableFor(1680));
    expect(url).toContain(SHORT_A);
    expect(url).not.toContain(SHORT_B);
  });

  it('returns null for a spent token so the caller re-mints instead of rendering it', () => {
    // The regression: an expired token used to produce a perfectly well-formed URL that
    // the Worker answered with 403, which the player showed as a dead black card.
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, tokenUsableFor(-1))).toBeNull();
  });

  it('returns null when there is no token at all', () => {
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, undefined)).toBeNull();
  });

  it('signs a thumbnail with the poster pair and the video with the playback pair', () => {
    const token = { exp: 1111, sig: 'play', p_exp: 2222, p_sig: 'poster', usableUntilMs: Date.now() + 1000, posterUsableUntilMs: Date.now() + 1000 };
    expect(shortMediaUrl(SHORT_A, POSTER_KEY, token)).toBe(`/shorts-media/${SHORT_A}/poster.webp?exp=2222&sig=poster`);
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, token)).toBe(`/shorts-media/${SHORT_A}/video.mp4?exp=1111&sig=play`);
  });

  it('keeps the poster painted while the playback pair is being renewed', () => {
    // A transient wait shows a still image and a spinner, not black.
    const token = { exp: 1111, sig: 'play', p_exp: 2222, p_sig: 'poster', usableUntilMs: Date.now() - 1, posterUsableUntilMs: Date.now() + 1000 };
    expect(shortMediaUrl(SHORT_A, POSTER_KEY, token)).toContain('sig=poster');
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, token)).toBeNull();
  });

  it('falls back to the playback pair for a thumbnail without a poster pair, and closes when that is spent', () => {
    expect(shortMediaUrl(SHORT_A, POSTER_KEY, tokenUsableFor(10))).toContain('sig=abc123');
    expect(shortMediaUrl(SHORT_A, POSTER_KEY, tokenUsableFor(-1))).toBeNull();
    // A poster pair without its stamp is as good as absent: never signed with.
    const unstamped = { ...tokenUsableFor(-1), p_exp: 2222, p_sig: 'poster' };
    expect(shortMediaUrl(SHORT_A, POSTER_KEY, unstamped)).toBeNull();
  });
});

describe('fetchPlaybackTokens', () => {
  it('returns the minted tokens, stamped from the moment of receipt and the server ttl', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-15T12:00:00Z'));
    const receivedAt = Date.now();
    stubMint({ tokens: { [SHORT_A]: serverToken() }, ttl: 1800 });
    const { [SHORT_A]: token } = await fetchPlaybackTokens([SHORT_A]);
    expect(token).toMatchObject({ sig: 'abc123', usableUntilMs: receivedAt + (1800 - MARGIN) * 1000 });
    expect(isPlaybackTokenUsable(token)).toBe(true);
    // Spent exactly at the stamp — the margin before the server would 403 it, so renewal
    // is pre-emptive rather than a reaction to a failed request.
    vi.setSystemTime(receivedAt + (1800 - MARGIN) * 1000);
    expect(isPlaybackTokenUsable(token)).toBe(false);
  });

  it('with the device clock two hours ahead of the server, a fresh token is usable (A4)', async () => {
    vi.useFakeTimers();
    const serverNow = 1_800_000_000;
    vi.setSystemTime((serverNow + 2 * 3600) * 1000);
    stubMint({ tokens: { [SHORT_A]: { exp: serverNow + 1800, sig: 'fresh' } }, ttl: 1800 });
    const { [SHORT_A]: token } = await fetchPlaybackTokens([SHORT_A]);
    expect(isPlaybackTokenUsable(token)).toBe(true);
    // The URL still carries the server's own exp: that is what the Worker verifies.
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, token)).toBe(`/shorts-media/${SHORT_A}/video.mp4?exp=${serverNow + 1800}&sig=fresh`);
  });

  it('stamps the poster pair with its own lifetime, and only when one was declared', async () => {
    vi.useFakeTimers();
    const receivedAt = Date.now();
    stubMint({ tokens: { [SHORT_A]: { ...serverToken(), p_exp: 7777, p_sig: 'poster' }, [SHORT_B]: { ...serverToken(), p_exp: 7777, p_sig: 'poster' } }, ttl: 1800, poster_ttl: 86400 });
    const { [SHORT_A]: withPoster } = await fetchPlaybackTokens([SHORT_A]);
    expect(withPoster).toMatchObject({ p_exp: 7777, p_sig: 'poster', posterUsableUntilMs: receivedAt + (86400 - MARGIN) * 1000 });
    clearPlaybackTokenCache();
    stubMint({ tokens: { [SHORT_B]: { ...serverToken(), p_exp: 7777, p_sig: 'poster' } }, ttl: 1800 });
    const { [SHORT_B]: withoutLifetime } = await fetchPlaybackTokens([SHORT_B]);
    expect(withoutLifetime.p_sig).toBeUndefined();
    expect(withoutLifetime.posterUsableUntilMs).toBeUndefined();
  });

  it('keeps only well-formed rendition entries', async () => {
    const good = { label: '540p', file: 'video-540p.mp4', width: 540, height: 960, bytes: 4_000_000, bitrate: 1_100_000 };
    stubMint({ tokens: { [SHORT_A]: { ...serverToken(), renditions: [good, { label: '4k', file: 'video-4k.mp4', width: 1, height: 1, bytes: 1, bitrate: 1 }, { label: '360p', file: '../etc', width: 1, height: 1, bytes: 1, bitrate: 1 }, 'junk'] } }, ttl: 1800 });
    const { [SHORT_A]: token } = await fetchPlaybackTokens([SHORT_A]);
    expect(token.renditions).toEqual([good]);
  });

  it('keeps the server\'s three answers apart: minted, refused, undecided', async () => {
    stubMint({ tokens: { [SHORT_A]: serverToken() }, refused: [SHORT_B], undecided: [SHORT_C], ttl: 1800 });
    const batch = await fetchPlaybackTokenBatch([SHORT_A, SHORT_B, SHORT_C]);
    expect(Object.keys(batch.tokens)).toEqual([SHORT_A]);
    expect(batch.refused).toEqual([SHORT_B]);
    expect(batch.undecided).toEqual([SHORT_C]);
    expect(batch.retryAfterMs).toBeUndefined();
  });

  it('an id a verdict-aware answer forgot is undecided, never refused', async () => {
    stubMint({ tokens: {}, refused: [], undecided: [], ttl: 1800 });
    const batch = await fetchPlaybackTokenBatch([SHORT_A]);
    expect(batch.refused).toEqual([]);
    expect(batch.undecided).toEqual([SHORT_A]);
  });

  it('an answer from before the verdict sets existed treats silence as refusal', async () => {
    // Not an error: the server looked and said no. The caller renders "unavailable".
    stubMint({ tokens: {} });
    await expect(fetchPlaybackTokens([SHORT_A])).resolves.toEqual({});
    const batch = await fetchPlaybackTokenBatch([SHORT_A]);
    expect(batch.refused).toEqual([SHORT_A]);
    expect(batch.undecided).toEqual([]);
  });

  it('a 429 or 503 rejects with the status and the server\'s Retry-After', async () => {
    stubMint({ error: 'Too many requests.' }, 429, { 'Retry-After': '30' });
    await expect(fetchPlaybackTokens([SHORT_A])).rejects.toMatchObject({ name: 'ShortsPlaybackTokenError', status: 429, retryAfterMs: 30_000 });
    clearPlaybackTokenCache();
    stubMint({ undecided: [SHORT_A] }, 503, { 'Retry-After': '10' });
    await expect(fetchPlaybackTokens([SHORT_A])).rejects.toMatchObject({ status: 503, retryAfterMs: 10_000 });
  });

  it('THROWS on a failed request instead of pretending nothing was minted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    await expect(fetchPlaybackTokens([SHORT_A])).rejects.toBeInstanceOf(ShortsPlaybackTokenError);
  });

  it('THROWS when a 200 is not JSON — the SPA shell answering a misrouted request', async () => {
    // Exactly the local-development failure: /api/shorts/* fell through to the dev
    // server's SPA fallback, which answers 200 text/html. Swallowing it produced a silent
    // black video with no spinner and no message.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html><html></html>', {
      status: 200, headers: { 'Content-Type': 'text/html' },
    })));
    await expect(fetchPlaybackTokens([SHORT_A])).rejects.toMatchObject({ name: 'ShortsPlaybackTokenError', status: 200 });
  });

  it('reports a network failure as a request failure with status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    await expect(fetchPlaybackTokens([SHORT_A])).rejects.toMatchObject({ name: 'ShortsPlaybackTokenError', status: 0 });
  });

  it('does not call the network for an empty id list', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    await expect(fetchPlaybackTokens([])).resolves.toEqual({});
    expect(spy).not.toHaveBeenCalled();
  });

  it('sends the warm ids — only the ones it is actually minting — and a timeout signal', async () => {
    const spy = stubMint({ tokens: { [SHORT_A]: serverToken(), [SHORT_B]: serverToken() }, ttl: 1800 });
    await fetchPlaybackTokens([SHORT_A, SHORT_B], [SHORT_A, SHORT_B]);
    const [, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ short_ids: [SHORT_A, SHORT_B], warm: [SHORT_A, SHORT_B] });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    // A is now in memory: a request naming A to warm mints and warms only B.
    invalidatePlaybackToken(SHORT_B);
    await fetchPlaybackTokens([SHORT_A, SHORT_B], [SHORT_A, SHORT_B]);
    expect(JSON.parse(String((spy.mock.calls[1] as unknown as [string, RequestInit])[1].body))).toEqual({ short_ids: [SHORT_B], warm: [SHORT_B] });
    // And nothing to warm sends no `warm` at all.
    invalidatePlaybackToken(SHORT_B);
    await fetchPlaybackTokens([SHORT_B]);
    expect(JSON.parse(String((spy.mock.calls[2] as unknown as [string, RequestInit])[1].body))).toEqual({ short_ids: [SHORT_B] });
  });

  it('a mint that never answers fails after the timeout, and the next call asks again', async () => {
    vi.useFakeTimers();
    withoutNativeTimeoutSignal();
    const spy = hangingFetch();
    vi.stubGlobal('fetch', spy);
    const first = fetchPlaybackTokens([SHORT_A]);
    const failed = expect(first).rejects.toMatchObject({ name: 'ShortsPlaybackTokenError', status: 0 });
    await vi.advanceTimersByTimeAsync(SHORTS_PLAYBACK.tokenRequestTimeoutMs + 1);
    await failed;
    await vi.advanceTimersByTimeAsync(0);
    // The hung request is no longer "in flight": asking again is a new request, not a
    // second subscription to the promise that never settled.
    const second = fetchPlaybackTokens([SHORT_A]).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(spy).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(SHORTS_PLAYBACK.tokenRequestTimeoutMs + 1);
    await second;
  });

  it('a session lookup that never answers fails after the same timeout: the deadline covers the whole request', async () => {
    // supabase-js waits for ever on a navigator lock another tab holds; the fetch's own signal
    // never gets a chance. An ask that never settles would be joined by every re-ask.
    vi.useFakeTimers();
    withoutNativeTimeoutSignal();
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const auth = supabase.auth as unknown as { getSession: () => Promise<unknown> };
    const getSession = auth.getSession;
    auth.getSession = () => new Promise(() => undefined);
    try {
      const failed = expect(fetchPlaybackTokens([SHORT_A])).rejects.toMatchObject({ name: 'ShortsPlaybackTokenError', status: 0 });
      await vi.advanceTimersByTimeAsync(SHORTS_PLAYBACK.tokenRequestTimeoutMs + 1);
      await failed;
      expect(spy).not.toHaveBeenCalled();
    } finally {
      auth.getSession = getSession;
    }
  });

  it('a deadline that fires while the body is still arriving is no answer (status 0), not the 200 of its headers', async () => {
    // The headers came and the body never finished: the same dead socket as no answer at all.
    // Reported with the headers' 200 it read as a refusal of the request, which the feed never
    // asks again about on its own.
    vi.useFakeTimers();
    withoutNativeTimeoutSignal();
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => new Response(
      new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener('abort', () => controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )));
    const failed = expect(fetchPlaybackTokens([SHORT_A])).rejects.toMatchObject({ name: 'ShortsPlaybackTokenError', status: 0 });
    await vi.advanceTimersByTimeAsync(SHORTS_PLAYBACK.tokenRequestTimeoutMs + 1);
    await failed;
  });
});

describe('primePlaybackTokens', () => {
  it('stamps the aggregator\'s tokens with the payload lifetimes at the moment of receipt', async () => {
    const receivedAt = Date.now();
    const primed = primePlaybackTokens(
      { [SHORT_A]: { ...serverToken('home'), p_exp: 7777, p_sig: 'poster' } },
      { ttl: 1800, posterTtl: 86400 },
      receivedAt,
    );
    expect(primed).toBe(1);
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const { [SHORT_A]: token } = await fetchPlaybackTokens([SHORT_A]);
    expect(spy).not.toHaveBeenCalled();
    expect(token).toMatchObject({
      sig: 'home',
      usableUntilMs: receivedAt + (1800 - MARGIN) * 1000,
      p_sig: 'poster',
      posterUsableUntilMs: receivedAt + (86400 - MARGIN) * 1000,
    });
  });

  it('preserves a stamp already present instead of giving the token a second life', async () => {
    // A token re-primed from a cached payload a second after it was stamped: the stamp
    // stays where it was, never "now + ttl" again.
    const receivedAt = Date.now();
    const stamped = { ...serverToken('old'), usableUntilMs: receivedAt + 5000 };
    expect(primePlaybackTokens({ [SHORT_A]: stamped }, { ttl: 1800 }, receivedAt + 1000)).toBe(1);
    vi.stubGlobal('fetch', vi.fn());
    const { [SHORT_A]: token } = await fetchPlaybackTokens([SHORT_A]);
    expect(token.usableUntilMs).toBe(receivedAt + 5000);
    // And re-primed after its stamp, it is not revived either.
    clearPlaybackTokenCache();
    expect(primePlaybackTokens({ [SHORT_A]: stamped }, { ttl: 1800 }, receivedAt + 100_000)).toBe(0);
  });

  it('a batch names the lifetimes the server declared', async () => {
    stubMint({ tokens: { [SHORT_A]: { ...serverToken(), p_exp: 7777, p_sig: 'poster' } }, ttl: 1800, poster_ttl: 86400 });
    const batch = await fetchPlaybackTokenBatch([SHORT_A]);
    expect(batch.ttl).toBe(1800);
    expect(batch.posterTtl).toBe(86400);
    // Answered from memory: the fallback lifetime, and the token's own stamp still decides.
    vi.stubGlobal('fetch', vi.fn());
    const cached = await fetchPlaybackTokenBatch([SHORT_A]);
    expect(cached.ttl).toBe(SHORTS_PLAYBACK.tokenFallbackTtlSeconds);
    expect(cached.tokens[SHORT_A]?.sig).toBe('abc123');
  });

  it('ignores a token whose stamp has already passed', async () => {
    const stale = { ...serverToken('stale'), usableUntilMs: Date.now() - 1 };
    expect(primePlaybackTokens({ [SHORT_A]: stale }, { ttl: 1800 })).toBe(0);
    const spy = stubMint({ tokens: { [SHORT_A]: serverToken('fresh') }, ttl: 1800 });
    const { [SHORT_A]: token } = await fetchPlaybackTokens([SHORT_A]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(token.sig).toBe('fresh');
  });
});

describe('classifyShortMediaFailure', () => {
  const stub = (init: ResponseInit) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', init)));

  it('reads 403 as an expired authorization, which is recoverable', async () => {
    stub({ status: 403 });
    await expect(classifyShortMediaFailure('/shorts-media/x/video.mp4')).resolves.toBe('expired');
  });

  it('reads 404 as genuinely missing media', async () => {
    stub({ status: 404 });
    await expect(classifyShortMediaFailure('/shorts-media/x/video.mp4')).resolves.toBe('missing');
  });

  it('reads 5xx as transient', async () => {
    stub({ status: 503 });
    await expect(classifyShortMediaFailure('/shorts-media/x/video.mp4')).resolves.toBe('transient');
  });

  it('reads a reachable object as transient — the bytes are there, the decode was not', async () => {
    stub({ status: 206 });
    await expect(classifyShortMediaFailure('/shorts-media/x/video.mp4')).resolves.toBe('transient');
  });

  it('reads a network failure as transient rather than as a deleted video', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    await expect(classifyShortMediaFailure('/shorts-media/x/video.mp4')).resolves.toBe('transient');
  });

  it('probes with a one-byte range and a timeout, so classifying costs no real download and never hangs', async () => {
    const spy = vi.fn(async () => new Response('', { status: 403 }));
    vi.stubGlobal('fetch', spy);
    await classifyShortMediaFailure('/shorts-media/x/video.mp4');
    expect(spy).toHaveBeenCalledWith('/shorts-media/x/video.mp4', expect.objectContaining({
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
    }));
    expect((spy.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBeInstanceOf(AbortSignal);
  });

  it('a probe that never answers reads as transient after the timeout', async () => {
    vi.useFakeTimers();
    withoutNativeTimeoutSignal();
    vi.stubGlobal('fetch', hangingFetch());
    const verdict = classifyShortMediaFailure('/shorts-media/x/video.mp4');
    await vi.advanceTimersByTimeAsync(SHORTS_PLAYBACK.mediaProbeTimeoutMs + 1);
    await expect(verdict).resolves.toBe('transient');
  });
});

describe('reopening a Short after closing it', () => {
  it('reuses the still-valid token from memory, with no second network call', async () => {
    // This is what makes a re-open instant rather than a round trip. The token is only
    // held in memory — never written to storage — so it cannot outlive the tab and go
    // stale the way a persisted one would.
    const spy = stubMint({ tokens: { [SHORT_A]: serverToken('first') }, ttl: 1800 });

    const open = await fetchPlaybackTokens([SHORT_A]);
    const reopen = await fetchPlaybackTokens([SHORT_A]);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, open[SHORT_A])).toContain('sig=first');
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, reopen[SHORT_A])).toContain('sig=first');
  });

  it('mints a fresh token once the cached one is invalidated by a rejected media request', async () => {
    const signatures = ['first', 'second'];
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ tokens: { [SHORT_A]: serverToken(signatures.shift()) }, ttl: 1800 })));

    const open = await fetchPlaybackTokens([SHORT_A]);
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, open[SHORT_A])).toContain('sig=first');

    invalidatePlaybackToken(SHORT_A);
    const reopen = await fetchPlaybackTokens([SHORT_A]);
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, reopen[SHORT_A])).toContain('sig=second');
  });

  it('deduplicates concurrent requests for the same Short into one mint', async () => {
    // Two surfaces (the feed and a profile grid) asking in the same tick must not each
    // fire their own playback-token request.
    const spy = stubMint({ tokens: { [SHORT_A]: serverToken('shared') }, ttl: 1800 });

    const [a, b] = await Promise.all([
      fetchPlaybackTokens([SHORT_A]),
      fetchPlaybackTokens([SHORT_A]),
    ]);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(a[SHORT_A]?.sig).toBe('shared');
    expect(b[SHORT_A]?.sig).toBe('shared');
  });

  it('reads only its own ids out of a shared in-flight batch', async () => {
    stubMint({ tokens: { [SHORT_A]: serverToken() }, refused: [SHORT_B], undecided: [], ttl: 1800 });
    const [feed, grid] = await Promise.all([
      fetchPlaybackTokenBatch([SHORT_A, SHORT_B]),
      fetchPlaybackTokenBatch([SHORT_A]),
    ]);
    expect(feed.refused).toEqual([SHORT_B]);
    expect(grid.refused).toEqual([]);
    expect(grid.tokens[SHORT_A]?.sig).toBe('abc123');
  });

  it('clears every cached token on sign-out, so the next account re-mints', async () => {
    const signatures = ['user-a', 'user-b'];
    const spy = vi.fn(async () => jsonResponse({ tokens: { [SHORT_A]: serverToken(signatures.shift()) }, ttl: 1800 }));
    vi.stubGlobal('fetch', spy);

    await fetchPlaybackTokens([SHORT_A]);
    clearPlaybackTokenCache();
    const afterSwitch = await fetchPlaybackTokens([SHORT_A]);

    expect(spy).toHaveBeenCalledTimes(2);
    expect(afterSwitch[SHORT_A]?.sig).toBe('user-b');
  });

  it('does not carry a stale token forward as a playable URL', () => {
    const stale = tokenUsableFor(-1);
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, stale)).toBeNull();
    expect(isPlaybackTokenUsable(stale)).toBe(false);
  });
});

describe('playback_error and the Worker that records it (A10)', () => {
  beforeEach(() => {
    resetWorkerCapabilitiesForTests();
    resetEngagementPipeline();
  });
  afterEach(() => {
    resetWorkerCapabilitiesForTests();
    resetEngagementPipeline();
  });

  /** A Worker that mints like `mint` and accepts every engagement batch. */
  const stubWorker = (mint: unknown) => {
    const spy = vi.fn(async (url: string) => (url === '/api/events/shorts'
      ? new Response(JSON.stringify({ accepted: true }), { status: 202 })
      : jsonResponse(mint)));
    vi.stubGlobal('fetch', spy);
    return spy;
  };
  const queued = (spy: ReturnType<typeof stubWorker>) => spy.mock.calls
    .filter((call) => (call as unknown[])[0] === '/api/events/shorts')
    .map((call) => JSON.parse(String(((call as unknown[])[1] as RequestInit).body)).items[0].events);

  it('the Worker in production (a mint without verdict sets) is never sent one — nor a batch of nothing else', async () => {
    // That Worker skips the type event by event and answers an errors-only batch with a 400,
    // after charging the account's engagement limiter for it.
    const spy = stubWorker({ tokens: { [SHORT_A]: serverToken() }, ttl: 1800 });
    await fetchPlaybackTokens([SHORT_A]);
    await recordShortEngagement(SHORT_A, [{ type: 'impression' }, { type: 'playback_error', reason: 'no_token' }], 'for_you');
    await recordShortEngagement(SHORT_B, [{ type: 'playback_error', reason: 'stalled' }], 'for_you');
    expect(queued(spy)).toEqual([[{ type: 'impression' }]]);
  });

  it('a Worker whose mint tells the verdicts apart gets them, alone or not, as designed', async () => {
    const spy = stubWorker({ tokens: { [SHORT_A]: serverToken() }, refused: [], undecided: [], ttl: 1800 });
    await fetchPlaybackTokens([SHORT_A]);
    await recordShortEngagement(SHORT_A, [{ type: 'impression' }, { type: 'playback_error', reason: 'no_token' }], 'for_you');
    await recordShortEngagement(SHORT_B, [{ type: 'playback_error', reason: 'stalled' }], 'for_you');
    expect(queued(spy)).toEqual([
      [{ type: 'impression' }, { type: 'playback_error', reason: 'no_token' }],
      [{ type: 'playback_error', reason: 'stalled' }],
    ]);
  });
});
