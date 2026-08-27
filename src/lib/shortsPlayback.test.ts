/**
 * Shorts — playback authorization on the client.
 *
 * These cover the bug this file was written for: a Short played once, then would not play
 * again. The authorization is short-lived by design, so everything here is about treating
 * an aged-out token as something to RENEW rather than as a missing video.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHORTS_PLAYBACK } from './shortsConfig';
import {
  ShortsPlaybackTokenError,
  classifyShortMediaFailure,
  fetchPlaybackTokens,
  isPlaybackTokenUsable,
  shortMediaUrl,
} from './shortsClient';

vi.mock('./supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'jwt' } } }) } },
}));

const SHORT_A = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const SHORT_B = '11111111-2222-3333-4444-555555555555';
const VIDEO_KEY = `shorts/final/${SHORT_A}/video.mp4`;

const nowSeconds = () => Math.floor(Date.now() / 1000);
const tokenExpiringIn = (seconds: number) => ({ exp: nowSeconds() + seconds, sig: 'abc123' });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isPlaybackTokenUsable', () => {
  it('accepts a freshly minted token', () => {
    expect(isPlaybackTokenUsable(tokenExpiringIn(1800))).toBe(true);
  });

  it('rejects an expired token', () => {
    expect(isPlaybackTokenUsable(tokenExpiringIn(-60))).toBe(false);
  });

  it('rejects a token inside the safety margin, BEFORE the server would 403 it', () => {
    // This is what makes renewal pre-emptive rather than a reaction to a failed request:
    // the token is still technically valid here and is replaced anyway.
    const almostExpired = tokenExpiringIn(SHORTS_PLAYBACK.tokenSafetyMarginSeconds - 10);
    expect(isPlaybackTokenUsable(almostExpired)).toBe(false);
  });

  it('treats a missing or malformed token as unusable rather than throwing', () => {
    expect(isPlaybackTokenUsable(undefined)).toBe(false);
    expect(isPlaybackTokenUsable(null)).toBe(false);
    expect(isPlaybackTokenUsable({ exp: nowSeconds() + 999, sig: '' })).toBe(false);
    expect(isPlaybackTokenUsable({ exp: NaN, sig: 'abc' })).toBe(false);
  });
});

describe('shortMediaUrl', () => {
  it('builds a stable gateway URL and never a presigned storage URL', () => {
    const token = tokenExpiringIn(1800);
    const url = shortMediaUrl(SHORT_A, VIDEO_KEY, token);
    expect(url).toBe(`/shorts-media/${SHORT_A}/video.mp4?exp=${token.exp}&sig=abc123`);
    // The R2 key never leaves the server, and nothing here resembles an S3 presign.
    expect(url).not.toContain('shorts/final');
    expect(url).not.toContain('X-Amz-Signature');
    expect(url).not.toMatch(/^https?:\/\//);
  });

  it('scopes the URL to its own short, so A authorization cannot address B', () => {
    const url = shortMediaUrl(SHORT_A, VIDEO_KEY, tokenExpiringIn(1800));
    expect(url).toContain(SHORT_A);
    expect(url).not.toContain(SHORT_B);
  });

  it('returns null for an expired token so the caller re-mints instead of rendering it', () => {
    // The regression: an expired token used to produce a perfectly well-formed URL that
    // the Worker answered with 403, which the player showed as a dead black card.
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, tokenExpiringIn(-1))).toBeNull();
  });

  it('returns null when there is no token at all', () => {
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, undefined)).toBeNull();
  });
});

describe('fetchPlaybackTokens', () => {
  it('returns the minted tokens on success', async () => {
    const tokens = { [SHORT_A]: tokenExpiringIn(1800) };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ tokens }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })));
    await expect(fetchPlaybackTokens([SHORT_A])).resolves.toEqual(tokens);
  });

  it('reports an empty map when the server declines to mint for an id', async () => {
    // Not an error: the server looked and said no. The caller renders "unavailable".
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ tokens: {} }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })));
    await expect(fetchPlaybackTokens([SHORT_A])).resolves.toEqual({});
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
    await expect(fetchPlaybackTokens([SHORT_A])).rejects.toBeInstanceOf(ShortsPlaybackTokenError);
  });

  it('does not call the network for an empty id list', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    await expect(fetchPlaybackTokens([])).resolves.toEqual({});
    expect(spy).not.toHaveBeenCalled();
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

  it('probes with a one-byte range, so classifying costs no real download', async () => {
    const spy = vi.fn(async () => new Response('', { status: 403 }));
    vi.stubGlobal('fetch', spy);
    await classifyShortMediaFailure('/shorts-media/x/video.mp4');
    expect(spy).toHaveBeenCalledWith('/shorts-media/x/video.mp4', {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
    });
  });
});

describe('reopening a Short after closing it', () => {
  it('is a fresh mint each time, because nothing persists the authorization', async () => {
    const first = { [SHORT_A]: { exp: nowSeconds() + 1800, sig: 'first' } };
    const second = { [SHORT_A]: { exp: nowSeconds() + 1800, sig: 'second' } };
    const responses = [first, second];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ tokens: responses.shift() }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )));

    const open = await fetchPlaybackTokens([SHORT_A]);
    const reopen = await fetchPlaybackTokens([SHORT_A]);

    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, open[SHORT_A])).toContain('sig=first');
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, reopen[SHORT_A])).toContain('sig=second');
  });

  it('re-mints rather than reusing the token the first open left behind', () => {
    // The stale token from the earlier session is not carried forward as a playable URL.
    const stale = tokenExpiringIn(-1);
    expect(shortMediaUrl(SHORT_A, VIDEO_KEY, stale)).toBeNull();
    expect(isPlaybackTokenUsable(stale)).toBe(false);
  });
});
