// @vitest-environment jsdom
/**
 * Shorts — the black card in "Para ti", as the acceptance tests of
 * docs/shorts-renditions-e-ecra-preto.md §1.3 state them. The REAL feed and the REAL player
 * run together; only the mint is answered by the test, and every clock is a fake one.
 *
 * What the owner saw: a card with the ring spinner, no poster, no sentence, no button, for
 * the rest of the session. Every test here is a promise that this state is bounded.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHORTS_PLAYBACK } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortPlaybackTokenBatch } from '../../lib/shortsClient';
import { ShortsPlaybackTokenError } from '../../lib/shortsClient';
import { ShortsFeed } from './ShortsFeed';

const mocks = vi.hoisted(() => ({
  mint: vi.fn(),
  invalidate: vi.fn(),
  classify: vi.fn(async () => 'transient' as const),
  network: new Set<(state: string) => void>(),
  // The Worker these batches come from: the verdict-aware one, unless a test says otherwise.
  verdictAware: true,
}));
vi.mock('../../lib/supabase', () => ({ supabase: {}, AUTH_STORAGE_KEY: 'test-auth' }));
vi.mock('../../lib/socialApi', () => ({ socialApi: {} }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
// The real token helpers (usability by stamp, the URL by scope); only the network is ours.
vi.mock('../../lib/shortsClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/shortsClient')>();
  return {
    ...actual,
    fetchPlaybackTokenBatch: (ids: string[], warm: string[]) => mocks.mint(ids, warm),
    invalidatePlaybackToken: mocks.invalidate,
    mintTellsVerdictsApart: () => mocks.verdictAware,
    classifyShortMediaFailure: mocks.classify,
    recordShortEngagement: vi.fn(async () => undefined),
    recordShortEngagementOnExit: vi.fn(),
  };
});
vi.mock('../../lib/networkStatus', () => ({
  subscribeToNetworkState: (listener: (state: string) => void) => {
    mocks.network.add(listener);
    return () => mocks.network.delete(listener);
  },
}));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'alice' } }, profile: { accompanying_count: 0 } }) }));
// No rails and no ads: a timeline index is a Short index.
vi.mock('../../hooks/usePeopleSuggestionFrequency', () => ({ usePeopleSuggestionFrequency: () => ({ enabled: false, budget: null }) }));
vi.mock('../../hooks/usePeopleSuggestions', () => ({ usePeopleSuggestions: () => ({ people: [], dismiss: vi.fn() }) }));
vi.mock('../../hooks/useCommunitySuggestionFrequency', () => ({ useCommunitySuggestionFrequency: () => ({ enabled: false, budget: null }) }));
vi.mock('../../hooks/useCommunitySuggestions', () => ({ useCommunitySuggestions: () => ({ communities: [], join: vi.fn(), dismiss: vi.fn(), busy: false }) }));
vi.mock('../../lib/sponsoredShorts', async () => ({ ...(await vi.importActual<object>('../../lib/sponsoredShorts')), useSponsoredShorts: () => ({ adAt: () => undefined }) }));
vi.mock('../ads/ShortAdSlide', () => ({ ShortAdSlide: () => null }));
vi.mock('./ShortSuggestions', () => ({ ShortPeopleSuggestions: () => null, ShortCommunitySuggestions: () => null }));
// The real player, inside a card stripped to what these tests read.
vi.mock('./ShortCard', async () => {
  const { ShortPlayer } = await import('./ShortPlayer');
  return {
    ShortCard: (p: any) => (
      <div
        data-player={p.short.id}
        data-active={p.isActive}
        data-token={p.token?.sig}
        data-refused={p.tokenRefused || undefined}
        data-failed={p.tokenFailed || undefined}
        data-stalled={p.tokenStalled || undefined}
        data-undecided={p.tokenUndecided || undefined}
      >
        <ShortPlayer
          short={p.short} token={p.token}
          tokenFailed={p.tokenFailed} tokenRefused={p.tokenRefused} tokenStalled={p.tokenStalled} tokenUndecided={p.tokenUndecided}
          onRetryToken={p.onRetryToken} onPlaybackError={p.onPlaybackError} onTokenStall={p.onTokenStall}
          isActive={p.isActive} isNear={p.isNear} isNext={p.isNext} muted={p.muted} surface={p.surface}
        />
        <button type="button" data-dismiss={p.short.id} onClick={() => p.onDismiss(p.short.id)} />
      </div>
    ),
  };
});
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const MARGIN = SHORTS_PLAYBACK.tokenSafetyMarginSeconds;
const videos = Array.from({ length: 30 }, (_, i) => ({
  id: 'video-' + i, published_at: '2026-10-04T00:00:00Z', caption: '', page_name: 'Página',
  video_path: `shorts/final/video-${i}/video.mp4`, poster_path: `shorts/thumbnails/video-${i}/poster.webp`,
  master_manifest_path: null, width: 720, height: 1280, playback_type: 'mp4',
} as unknown as ShortFeedItem));
const loadPage = vi.fn(async () => videos);

/** A token as the client stamps it on receipt: usable for the Worker's ttl less the margin. */
const tokenFor = (sig = 'token') => ({
  exp: Math.floor(Date.now() / 1000) + 1800, sig, usableUntilMs: Date.now() + (1800 - MARGIN) * 1000,
});
type Verdict = 'token' | 'refused' | 'undecided';
const batch = (ids: string[], answer: (id: string) => Verdict = () => 'token'): ShortPlaybackTokenBatch => {
  const result: ShortPlaybackTokenBatch = { tokens: {}, refused: [], undecided: [], ttl: 1800 };
  for (const id of ids) {
    const verdict = answer(id);
    if (verdict === 'token') result.tokens[id] = tokenFor();
    else result[verdict].push(id);
  }
  return result;
};
type Pending = { ids: string[]; warm: string[]; resolve: (b: ShortPlaybackTokenBatch) => void; reject: (e: unknown) => void };
let requests: Pending[];
/** Mints that answer only when the test says so. */
const holdMints = () => mocks.mint.mockImplementation((ids: string[], warm: string[]) =>
  new Promise<ShortPlaybackTokenBatch>((resolve, reject) => requests.push({ ids, warm, resolve, reject })));
const asksFor = (id: string) => mocks.mint.mock.calls.filter((call) => (call[0] as string[]).includes(id)).length;
const button = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === text);

let observers: Array<{ callback: IntersectionObserverCallback; nodes: Set<Element> }>;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
let queryClient: QueryClient;
async function render(props: Partial<React.ComponentProps<typeof ShortsFeed>> = {}) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <ShortsFeed surface="for_you" resetKey="stream" loadPage={loadPage} emptyMessage="empty" {...props} />
      </QueryClientProvider>,
    );
  });
}
function activate(index: number) {
  const node = host.querySelector('[data-index="' + index + '"]')!;
  act(() => {
    for (const observer of [...observers]) {
      if (observer.nodes.has(node)) observer.callback([{ target: node, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], {} as IntersectionObserver);
    }
  });
}
/**
 * Advances the clock one `step` per act: React flushes a timer's state update only when the
 * act scope it fired in ends, so a chain of timers (a backoff ending → a mint → its answer →
 * the next backoff) needs one act per link to run as it does in a browser.
 */
const tick = async (ms: number, step = 1000) => {
  for (let left = ms; left > 0; left -= step) {
    const slice = Math.min(step, left);
    await act(async () => { await vi.advanceTimersByTimeAsync(slice); });
  }
};
const card = (id: string) => host.querySelector(`[data-player="${id}"]`)!;

beforeEach(() => {
  vi.useFakeTimers();
  // The backoff is jittered ±30 %; pinned to its nominal value here so the clock is exact.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  requests = [];
  mocks.mint.mockReset();
  mocks.mint.mockImplementation(async (ids: string[]) => batch(ids));
  mocks.invalidate.mockClear();
  mocks.network.clear();
  mocks.verdictAware = true;
  loadPage.mockClear();
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = vi.fn();
  HTMLMediaElement.prototype.load = vi.fn();
  observers = [];
  vi.stubGlobal('IntersectionObserver', class {
    state: { callback: IntersectionObserverCallback; nodes: Set<Element> };
    constructor(callback: IntersectionObserverCallback) { this.state = { callback, nodes: new Set() }; observers.push(this.state); }
    observe(node: Element) { this.state.nodes.add(node); }
    disconnect() { this.state.nodes.clear(); }
  });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  HTMLElement.prototype.scrollIntoView = () => undefined;
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  queryClient.clear();
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the black card in Para ti (§1.3)', () => {
  it('is never black for more than 12 s without a token: one re-mint at 6 s, the button at 12 s', async () => {
    holdMints();
    await render();
    expect(requests).toHaveLength(1);
    expect(requests[0].ids[0]).toBe('video-0');
    // The state the owner photographed: no poster, no element, no sentence, no button.
    expect(card('video-0').querySelector('img')).toBeNull();
    expect(card('video-0').querySelector('video')).toBeNull();
    expect(host.textContent).not.toContain('Tentar novamente');

    await tick(SHORTS_PLAYBACK.tokenStallMs - 1);
    expect(requests).toHaveLength(1);
    await tick(1);
    // 6 s: ONE re-mint, for this card alone — the rest of the batch is still being asked about.
    expect(requests).toHaveLength(2);
    expect(requests[1].ids).toEqual(['video-0']);
    expect(host.textContent).not.toContain('Tentar novamente');

    await tick(SHORTS_PLAYBACK.tokenStallMs);
    // 12 s: the viewer gets the sentence and the button; never the final "já não está disponível".
    expect(card('video-0').getAttribute('data-stalled')).toBe('true');
    expect(card('video-0').textContent).toContain('Não foi possível carregar este vídeo.');
    expect(card('video-0').textContent).not.toContain('já não está disponível');
    // Nothing automatic for this card from here on. The rest of the batch, still without
    // any answer, is re-asked under the 15-s stale rule (A1) — at most three times — and
    // then handed to the viewer the same way.
    await tick(61_000);
    expect(asksFor('video-0')).toBe(2);
    expect(asksFor('video-1')).toBeLessThanOrEqual(1 + SHORTS_PLAYBACK.tokenMaxAutomaticRetries);
    expect(card('video-1').getAttribute('data-stalled')).toBe('true');
    const before = requests.length;

    await act(async () => { button('Tentar novamente')!.click(); });
    expect(requests).toHaveLength(before + 1);
    expect(requests[before].ids).toContain('video-0');

    // A late answer to the very first request still reaches the card: it plays.
    await act(async () => { requests[0].resolve(batch(requests[0].ids)); });
    expect(card('video-0').getAttribute('data-token')).toBe('token');
    expect(card('video-0').querySelector('video')).not.toBeNull();
    expect(host.textContent).not.toContain('Tentar novamente');
  });

  it('asks again about an undecided Short at most 3 times, never says it is gone, then offers the button', async () => {
    mocks.mint.mockImplementation(async (ids: string[]) => batch(ids, (id) => (id === 'video-1' ? 'undecided' : 'token')));
    await render();
    expect(asksFor('video-1')).toBe(1);
    expect(card('video-1').getAttribute('data-undecided')).toBe('true');
    // The backoff: 1 s, 3 s, 8 s.
    await tick(1000);
    expect(asksFor('video-1')).toBe(2);
    await tick(3000);
    expect(asksFor('video-1')).toBe(3);
    await tick(8000);
    expect(asksFor('video-1')).toBe(4);
    expect(card('video-1').getAttribute('data-stalled')).toBe('true');
    await tick(60_000);
    expect(asksFor('video-1')).toBe(4);
    expect(host.textContent).not.toContain('já não está disponível');
    // The other cards were never held up by it.
    expect(card('video-0').getAttribute('data-token')).toBe('token');

    activate(1);
    expect(card('video-1').textContent).toContain('Não foi possível carregar este vídeo.');
    // The button is the viewer's own ask, outside the automatic budget.
    await act(async () => { button('Tentar novamente')!.click(); });
    expect(asksFor('video-1')).toBe(5);
  });

  it('counts one answer once when the watchdog\'s re-ask joined the request already in flight', async () => {
    // The real client shares one request per id (fetchPlaybackTokenBatch), so the re-mint the
    // watchdog asks for at 6 s joins the first request when that is still out. Its "could not
    // decide" then reaches two asks, and must cost ONE automatic retry — not two.
    const inFlight = new Map<string, Promise<ShortPlaybackTokenBatch>>();
    mocks.mint.mockImplementation((ids: string[], warm: string[]) => {
      const joined = ids.map((id) => inFlight.get(id)).find((request) => request !== undefined);
      if (joined) return joined;
      const request = new Promise<ShortPlaybackTokenBatch>((resolve, reject) => requests.push({ ids, warm, resolve, reject }));
      const settle = () => { for (const id of ids) if (inFlight.get(id) === request) inFlight.delete(id); };
      for (const id of ids) inFlight.set(id, request);
      request.then(settle, settle);
      return request;
    });
    await render();
    await tick(SHORTS_PLAYBACK.tokenStallMs);
    expect(asksFor('video-0')).toBe(2);
    expect(requests).toHaveLength(1);
    await act(async () => { requests[0].resolve(batch(requests[0].ids, (id) => (id === 'video-0' ? 'undecided' : 'token'))); });
    expect(card('video-1').getAttribute('data-token')).toBe('token');
    // The backoff goes on at its second step (3 s), where one answer leaves it — not its third.
    await tick(3000);
    expect(requests).toHaveLength(2);
    expect(requests[1].ids).toEqual(['video-0']);
  });

  it('does not ask again about a refused Short for 30 minutes, and says so without a button', async () => {
    mocks.mint.mockImplementation(async (ids: string[]) => batch(ids, (id) => (id === 'video-1' ? 'refused' : 'token')));
    await render();
    expect(asksFor('video-1')).toBe(1);
    activate(1);
    expect(card('video-1').getAttribute('data-refused')).toBe('true');
    expect(card('video-1').textContent).toContain('Este Short já não está disponível.');
    expect(card('video-1').textContent).not.toContain('Tentar novamente');

    await tick(29 * 60_000, 60_000);
    // The other tokens were renewed meanwhile (they live 28 min); this id was left alone.
    expect(mocks.mint.mock.calls.length).toBeGreaterThan(1);
    expect(asksFor('video-1')).toBe(1);
    expect(card('video-0').getAttribute('data-token')).toBe('token');

    await tick(2 * 60_000, 60_000);
    expect(asksFor('video-1')).toBe(2);
  });

  /** A refused Short (video-11) inside the window while video-13 wears the button; then the tap. */
  async function tapNextToARefusal() {
    mocks.mint.mockImplementationOnce(async (ids: string[]) => batch(ids, (id) => (id === 'video-11' ? 'refused' : 'token')));
    mocks.mint.mockImplementationOnce(async () => { throw new ShortsPlaybackTokenError(400); });
    await render();
    activate(8);
    await act(async () => undefined);
    activate(13);
    expect(card('video-13').getAttribute('data-failed')).toBe('true');
    expect(asksFor('video-11')).toBe(1);
    await act(async () => { button('Tentar novamente')!.click(); });
  }

  it('a tap on another card\'s button leaves a refusal alone when the Worker tells refusals apart', async () => {
    await tapNextToARefusal();
    expect(asksFor('video-13')).toBe(2);
    expect(asksFor('video-11')).toBe(1);
  });

  it('with the Worker before the verdict sets (silence means refusal), the tap asks again about a refused Short too, as production did', async () => {
    // That Worker's silence also covers a check that merely failed (shorts_get_one erred).
    mocks.verdictAware = false;
    await tapNextToARefusal();
    expect(asksFor('video-13')).toBe(2);
    expect(asksFor('video-11')).toBe(2);
  });

  it('honours a Retry-After: no automatic mint before it ends, the stalled card excluded after it', async () => {
    mocks.mint.mockImplementationOnce(async () => { throw new ShortsPlaybackTokenError(429, 30_000); });
    await render();
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    expect(card('video-0').getAttribute('data-undecided')).toBe('true');
    // 6 s: the watchdog defers to the pause instead of doubling it.
    await tick(SHORTS_PLAYBACK.tokenStallMs);
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    // 12 s: the button, still without a mint.
    await tick(SHORTS_PLAYBACK.tokenStallMs);
    expect(card('video-0').getAttribute('data-stalled')).toBe('true');
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    await tick(17_000);
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    // Past the 30 s the server asked for: the ids on the backoff, not the card handed to the viewer.
    await tick(1_500);
    expect(mocks.mint).toHaveBeenCalledTimes(2);
    expect(mocks.mint.mock.calls[1][0]).not.toContain('video-0');
    expect(mocks.mint.mock.calls[1][0]).toContain('video-1');
  });

  it('a tap on the button lifts a Retry-After pause: the viewer asked', async () => {
    mocks.mint.mockImplementationOnce(async () => { throw new ShortsPlaybackTokenError(429, 30_000); });
    await render();
    await tick(SHORTS_PLAYBACK.tokenStallMs * 2);
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    await act(async () => { button('Tentar novamente')!.click(); });
    expect(mocks.mint).toHaveBeenCalledTimes(2);
    expect(mocks.mint.mock.calls[1][0]).toContain('video-0');
    expect(card('video-0').getAttribute('data-token')).toBe('token');
  });

  it('the limiter\'s Retry-After of an hour holds automatic mints for a minute, not an hour', async () => {
    // worker/index.ts answers every 429 of the mint with `Retry-After: 3600`, however little of
    // its window is left; production asked again on the next swipe.
    mocks.mint.mockImplementationOnce(async () => { throw new ShortsPlaybackTokenError(429, 3_600_000); });
    await render();
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    await tick(59_000);
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    await tick(2000);
    expect(mocks.mint).toHaveBeenCalledTimes(2);
    // The swipe that follows finds its card playing.
    activate(1);
    expect(card('video-1').getAttribute('data-token')).toBe('token');
  });

  it('keeps a failed batch on the retry overlay when an OLDER batch succeeds after it', async () => {
    holdMints();
    await render();
    activate(12);
    expect(requests).toHaveLength(2);
    // The newer batch (video-13 onwards) is refused (a request the Worker rejects outright, 400); the older one answers afterwards.
    await act(async () => { requests[1].reject(new ShortsPlaybackTokenError(400)); });
    await act(async () => { requests[0].resolve(batch(requests[0].ids)); });
    expect(card('video-12').getAttribute('data-token')).toBe('token');
    expect(card('video-13').getAttribute('data-failed')).toBe('true');
    activate(13);
    expect(card('video-13').textContent).toContain('Não foi possível carregar este vídeo.');
    expect(requests).toHaveLength(2);
    // The connection coming back asks again for exactly the ids that failed.
    await act(async () => { for (const listener of mocks.network) listener('online'); });
    expect(requests).toHaveLength(3);
    expect(requests[2].ids).toEqual(expect.arrayContaining(requests[1].ids));
    expect(requests[2].ids).not.toContain('video-12');
  });

  it('asks again when the page comes back to the foreground after a mint failed', async () => {
    mocks.mint.mockImplementationOnce(async () => { throw new ShortsPlaybackTokenError(400); });
    await render();
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    expect(card('video-0').getAttribute('data-failed')).toBe('true');
    expect(card('video-0').textContent).toContain('Não foi possível carregar este vídeo.');
    // A failure is terminal for the scheduler: nothing automatic, however long.
    await tick(60_000);
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(mocks.mint).toHaveBeenCalledTimes(2);
    expect(card('video-0').getAttribute('data-token')).toBe('token');
    expect(card('video-0').querySelector('video')).not.toBeNull();
  });

  it('asks again on its own when a mint that left before the lock screen fails only after the page is back (iOS)', async () => {
    holdMints();
    await render();
    expect(requests).toHaveLength(1);
    // Locked and unlocked while the request was in flight: iOS suspended it, and the session
    // it carried aged out meanwhile — the refusal arrives only once the page is visible again,
    // after the foreground handler has run.
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(requests).toHaveLength(1);
    await act(async () => { requests[0].reject(new ShortsPlaybackTokenError(401)); });
    // Not the button: that failure happened while nobody was looking. One more ask, on the backoff.
    expect(card('video-0').getAttribute('data-failed')).toBeNull();
    expect(host.textContent).not.toContain('Tentar novamente');
    await tick(1000);
    expect(requests).toHaveLength(2);
    expect(requests[1].ids).toContain('video-0');
    await act(async () => { requests[1].resolve(batch(requests[1].ids)); });
    expect(card('video-0').getAttribute('data-token')).toBe('token');
    // A request that left AFTER the page came back and is refused is a failure of its own.
    activate(12);
    expect(requests).toHaveLength(3);
    await act(async () => { requests[2].reject(new ShortsPlaybackTokenError(400)); });
    expect(card('video-13').getAttribute('data-failed')).toBe('true');
  });

  it('a request that got no answer (network, timeout) is asked again on its own — the next swipes never meet a stranded error', async () => {
    // Production asked again on the next swipe; a terminal "failed" here left every card of
    // the batch on the error overlay until a tap.
    mocks.mint.mockImplementationOnce(async () => { throw new ShortsPlaybackTokenError(0); });
    await render();
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    expect(card('video-0').getAttribute('data-failed')).toBeNull();
    expect(host.textContent).not.toContain('Tentar novamente');
    await tick(1000);
    expect(mocks.mint).toHaveBeenCalledTimes(2);
    for (const index of [0, 1, 2, 3, 4, 5]) {
      activate(index);
      expect(card(`video-${index}`).getAttribute('data-token')).toBe('token');
    }
    expect(host.textContent).not.toContain('Tentar novamente');
  });

  it('a 401 from the mint is asked again on its own: the production Worker answers 401 when its Auth check hiccups', async () => {
    mocks.mint.mockImplementationOnce(async () => { throw new ShortsPlaybackTokenError(401); });
    await render();
    expect(card('video-0').getAttribute('data-failed')).toBeNull();
    expect(host.textContent).not.toContain('Tentar novamente');
    await tick(1000);
    expect(mocks.mint).toHaveBeenCalledTimes(2);
    expect(card('video-0').getAttribute('data-token')).toBe('token');
  });

  it('after its own deadline, the tab waits that long again before asking: a slow server gets no second query at 1 s', async () => {
    mocks.mint.mockImplementationOnce(async () => { throw new ShortsPlaybackTokenError(0, undefined, true); });
    await render();
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    await tick(SHORTS_PLAYBACK.tokenRequestTimeoutMs - 500);
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    await tick(1000);
    expect(mocks.mint).toHaveBeenCalledTimes(2);
    expect(card('video-0').getAttribute('data-token')).toBe('token');
  });

  it('a server error is transient too, and a connection that stays down costs three automatic asks, then the button', async () => {
    mocks.mint.mockImplementation(async () => { throw new ShortsPlaybackTokenError(0); });
    mocks.mint.mockImplementationOnce(async () => { throw new ShortsPlaybackTokenError(500); });
    await render();
    await tick(60_000);
    expect(asksFor('video-1')).toBe(1 + SHORTS_PLAYBACK.tokenMaxAutomaticRetries);
    expect(card('video-1').getAttribute('data-stalled')).toBe('true');
    expect(card('video-0').textContent).toContain('Não foi possível carregar este vídeo.');
    // The connection coming back asks again; nothing before it.
    const before = mocks.mint.mock.calls.length;
    await tick(60_000);
    expect(mocks.mint.mock.calls.length).toBe(before);
    mocks.mint.mockImplementation(async (ids: string[]) => batch(ids));
    await act(async () => { for (const listener of mocks.network) listener('online'); });
    expect(mocks.mint.mock.calls.length).toBe(before + 1);
    expect(card('video-0').getAttribute('data-token')).toBe('token');
  });

  it('a feed page that never answers becomes the retry screen within 15 s, and the button asks again', async () => {
    const page = vi.fn(() => new Promise<ShortFeedItem[]>(() => undefined));
    await render({ loadPage: page, resetKey: 'hang' });
    expect(page).toHaveBeenCalledTimes(1);
    await tick(SHORTS_PLAYBACK.feedPageTimeoutMs - 1);
    expect(host.textContent).not.toContain('Não foi possível carregar os Shorts.');
    await tick(1);
    expect(host.textContent).toContain('Não foi possível carregar os Shorts.');
    await act(async () => { button('Tentar de novo')!.click(); });
    expect(page).toHaveBeenCalledTimes(2);
  });

  it('a later page slower than 15 s leaves the stream open, and the next swipe near the end asks again (A8)', async () => {
    // Production appended such a page whenever it came. Ending the stream at the bound left the
    // viewer on the last card for good: no sentence, no button, nothing more to swipe to.
    const more = videos.slice(0, 12).map((short, i) => ({ ...short, id: 'more-' + i }));
    const page = vi.fn(async (): Promise<ShortFeedItem[]> => more);
    page.mockResolvedValueOnce(videos);
    page.mockImplementationOnce(() => new Promise<ShortFeedItem[]>(() => undefined));
    await render({ loadPage: page, resetKey: 'later' });
    activate(27);
    expect(page).toHaveBeenCalledTimes(2);
    await tick(SHORTS_PLAYBACK.feedPageTimeoutMs);
    // Nothing asks again on its own, however long the viewer stays.
    await tick(120_000, 10_000);
    expect(page).toHaveBeenCalledTimes(2);
    expect(host.querySelectorAll('[data-index]')).toHaveLength(videos.length);
    activate(28);
    expect(page).toHaveBeenCalledTimes(3);
    await act(async () => undefined);
    expect(host.querySelectorAll('[data-index]')).toHaveLength(videos.length + more.length);
  });

  it('a failed page is asked again only when the viewer acts, never in a loop (A8)', async () => {
    // Every page fails at once: if a failure re-ran the prefetch effect (a new loadMore), this
    // is where it would show, as a storm of requests.
    const page = vi.fn(async (): Promise<ShortFeedItem[]> => { throw new Error('offline'); });
    await render({ loadPage: page, resetKey: 'down' });
    // Nothing on screen: the retry screen, and nothing more on its own.
    await tick(60_000, 10_000);
    expect(page).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Não foi possível carregar os Shorts.');
    page.mockResolvedValueOnce(videos);
    await act(async () => { button('Tentar de novo')!.click(); });
    await tick(1000);
    expect(page).toHaveBeenCalledTimes(2);
    expect(host.querySelectorAll('[data-index]')).toHaveLength(videos.length);
    // Shorts on screen: one ask per swipe near the end, none in between.
    activate(27);
    expect(page).toHaveBeenCalledTimes(3);
    await tick(60_000, 10_000);
    expect(page).toHaveBeenCalledTimes(3);
    activate(28);
    expect(page).toHaveBeenCalledTimes(4);
    await tick(60_000, 10_000);
    expect(page).toHaveBeenCalledTimes(4);
    expect(host.querySelectorAll('[data-index]')).toHaveLength(videos.length);
  });

  it('a page that fails after the viewer hid the only Short on screen still ends on the retry screen (A8)', async () => {
    // What decides is what is on screen when the page fails, not the list it was asked with.
    const page = vi.fn(() => new Promise<ShortFeedItem[]>(() => undefined));
    await render({ surface: 'direct', resetKey: 'hidden', initialShort: videos[0], loadPage: page });
    expect(page).toHaveBeenCalledTimes(1);
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-dismiss="video-0"]')!.click(); });
    await tick(SHORTS_PLAYBACK.feedPageTimeoutMs);
    expect(host.textContent).toContain('Não foi possível carregar os Shorts.');
    await act(async () => { button('Tentar de novo')!.click(); });
    expect(page).toHaveBeenCalledTimes(2);
  });

  it('a handed-over poster pair paints the still image while the playback token is minted (A7)', async () => {
    holdMints();
    const handed = {
      exp: 1, sig: 'spent', usableUntilMs: Date.now() - 1,
      p_exp: 2222, p_sig: 'poster', posterUsableUntilMs: Date.now() + 86_400_000,
    };
    await render({ surface: 'direct', resetKey: 'deep', initialShort: videos[0], initialToken: handed });
    expect(card('video-0').querySelector('img')?.getAttribute('src')).toContain('/poster.webp?exp=2222&sig=poster');
    expect(card('video-0').querySelector('video')).toBeNull();
    expect(requests[0].ids).toContain('video-0');
    await act(async () => { requests[0].resolve(batch(requests[0].ids)); });
    expect(card('video-0').querySelector('video')).not.toBeNull();
    // The poster is still underneath, now signed with whichever pair the token offers.
    expect(card('video-0').querySelector('img')).not.toBeNull();
  });

  it('when everything settles, every card on screen holds a token or a verdict — never a silent spinner', async () => {
    mocks.mint.mockImplementation(async (ids: string[]) => batch(ids, (id) => (
      id === 'video-1' ? 'refused' : id === 'video-2' ? 'undecided' : 'token'
    )));
    await render();
    await tick(60_000);
    for (const index of [0, 1, 2, 3]) {
      activate(index);
      await tick(1000);
      for (const node of host.querySelectorAll('[data-player]')) {
        const settled = node.getAttribute('data-token') || node.getAttribute('data-refused')
          || node.getAttribute('data-stalled') || node.getAttribute('data-failed');
        expect(settled, node.getAttribute('data-player')!).toBeTruthy();
      }
    }
  });
});
