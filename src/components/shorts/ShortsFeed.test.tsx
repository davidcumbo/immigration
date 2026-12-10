// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShortsFeed } from './ShortsFeed';
import type { ShortFeedItem } from '../../lib/shortsClient';
import { discoveryBudget } from '../../lib/discovery/budget';
import { EMPTY_DISCOVERY_INVENTORY, EMPTY_DISCOVERY_SESSION, UNKNOWN_DISCOVERY_PROFILE } from '../../lib/discovery/types';
import { setShortsAutoAdvance } from '../../lib/playbackPrefs';

/**
 * The cadence the rails below are planned with is the REAL one: the budget a reader who
 * follows nobody gets, which is the common case on this platform and the top of the band —
 * one rail per three Shorts, twice that between two rails of the same kind, so people and
 * communities alternate (lib/discovery/budget.ts, lib/shortsSuggestions.ts).
 */
const railBudget = () => discoveryBudget({
  profile: { ...UNKNOWN_DISCOVERY_PROFILE, accompanying: 0, communities: 0, resolved: true },
  inventory: { ...EMPTY_DISCOVERY_INVENTORY, discovery: 20, exhausted: true },
  session: { ...EMPTY_DISCOVERY_SESSION, depth: 50 },
  personalized: true,
});
const mocks = vi.hoisted(() => ({ viewer: 'alice' as string | undefined, enabled: true, people: [] as any[], groups: [] as any[], tokens: vi.fn(), scroll: vi.fn(), ad: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: {}, AUTH_STORAGE_KEY: 'test-auth' }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ session: mocks.viewer ? { user: { id: mocks.viewer } } : null, profile: { accompanying_count: 0 } }) }));
// The cadence itself is the real one (lib/discovery/budget.ts): these two hooks only answer
// whether the rail may be shown, and with which budget it is planned.
vi.mock('../../hooks/usePeopleSuggestionFrequency', () => ({ usePeopleSuggestionFrequency: () => ({ enabled: mocks.enabled, budget: railBudget() }) }));
vi.mock('../../hooks/usePeopleSuggestions', () => ({ usePeopleSuggestions: () => ({ people: mocks.people, dismiss: vi.fn() }) }));
vi.mock('../../hooks/useCommunitySuggestionFrequency', () => ({ useCommunitySuggestionFrequency: () => ({ enabled: mocks.enabled, budget: railBudget() }) }));
vi.mock('../../hooks/useCommunitySuggestions', () => ({ useCommunitySuggestions: () => ({ communities: mocks.groups, join: vi.fn(), dismiss: vi.fn(), busy: false }) }));
// The ads engine is stood in for: adAt(n) is 'the ad after the n-th Short', the placement rule is real.
// useShortsAdOverlays stays real and needs QueryClientProvider around the feed.
vi.mock('../../lib/sponsoredShorts', async () => ({ ...(await vi.importActual<object>('../../lib/sponsoredShorts')), useSponsoredShorts: () => ({ adAt: (n: number) => mocks.ad(n) }) }));
vi.mock('../ads/ShortAdSlide', () => ({ ShortAdSlide: (p: any) => <button data-ad={p.choice.unit.id} data-active={p.isActive} onClick={p.onPlaybackComplete}>ad</button> }));
// A test answers a mint with the token map alone (as the Worker did before the verdict
// sets existed: silence meant refusal) or with a whole batch.
vi.mock('../../lib/shortsClient', () => ({
  fetchPlaybackTokenBatch: async (ids: string[], warm: string[]) => {
    const answer = await mocks.tokens(ids, warm) as Record<string, unknown>;
    return 'tokens' in answer ? answer : { tokens: answer, refused: ids.filter((id) => !answer[id]), undecided: [], ttl: 1800 };
  },
  invalidatePlaybackToken: vi.fn(),
  isPlaybackTokenUsable: (token: unknown) => Boolean(token),
  mintTellsVerdictsApart: () => true,
  ShortsPlaybackTokenError: class extends Error { constructor(readonly status: number, readonly retryAfterMs?: number) { super('failed'); } },
}));
vi.mock('../../lib/networkStatus', () => ({ subscribeToNetworkState: () => () => undefined }));
vi.mock('./ShortCard', () => ({ ShortCard: (p: any) => <button data-player={p.short.id} data-token={p.token?.sig} data-active={p.isActive} data-next={p.isNext} onClick={p.onPlaybackComplete}>video</button> }));
vi.mock('./ShortSuggestions', () => ({ ShortPeopleSuggestions: (p: any) => <button data-suggestions data-active={p.active} onClick={p.onContinue}>continue</button>, ShortCommunitySuggestions: (p: any) => <button data-groups data-active={p.active} onClick={p.onContinue}>groups</button> }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let observers: Array<{ callback: IntersectionObserverCallback; nodes: Set<Element> }>;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
let queryClient: QueryClient;
const videos = Array.from({ length: 30 }, (_, i) => ({ id: 'video-' + i, published_at: '2026-10-04T00:00:00Z' } as ShortFeedItem));
const loadPage = vi.fn(async () => videos);
async function render(resetKey = 'stream') {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <ShortsFeed surface="for_you" resetKey={resetKey} loadPage={loadPage} emptyMessage="empty" />
      </QueryClientProvider>,
    );
  });
}
function activate(index: number) {
  const node = host.querySelector('[data-index="' + index + '"]')!;
  act(() => { for (const observer of [...observers]) if (observer.nodes.has(node)) observer.callback([{ target: node, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], {} as IntersectionObserver); });
}
beforeEach(() => {
  mocks.groups = []; mocks.viewer = 'alice'; mocks.enabled = true; mocks.scroll.mockReset(); mocks.ad.mockReset();
  mocks.people = Array.from({ length: 50 }, (_, i) => ({ id: 'person-' + i, name: 'Person', reason: 'recent' }));
  mocks.tokens.mockReset(); mocks.tokens.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, { sig: 'token', exp: Math.floor(Date.now() / 1000) + 7200 }])));
  observers = [];
  vi.stubGlobal('IntersectionObserver', class {
    state: { callback: IntersectionObserverCallback; nodes: Set<Element> };
    constructor(callback: IntersectionObserverCallback) { this.state = { callback, nodes: new Set() }; observers.push(this.state); }
    observe(node: Element) { this.state.nodes.add(node); }
    disconnect() { this.state.nodes.clear(); }
  });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  // One scroll authority is scrollTop on the feed root (never scrollIntoView).
  // Give cards a stable vertical layout so seating writes a predictable offset.
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement) {
      const index = this.getAttribute('data-index');
      return index != null ? Number(index) * 100 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get(this: HTMLElement & { __scrollTop?: number }) {
      return this.__scrollTop ?? 0;
    },
    set(this: HTMLElement & { __scrollTop?: number }, value: number) {
      this.__scrollTop = value;
      // Record the seated timeline index (card height 100 in this harness).
      mocks.scroll(String(Math.round(Number(value) / 100)));
    },
  });
  HTMLElement.prototype.scrollIntoView = function () {
    throw new Error('scrollIntoView must not seat Shorts — use scrollTop only');
  };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  queryClient.clear();
  host.remove();
  setShortsAutoAdvance(false);
  vi.unstubAllGlobals();
  // Restore layout spies so later suites are not poisoned.
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (HTMLElement.prototype as { offsetTop?: unknown }).offsetTop;
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (HTMLElement.prototype as { scrollTop?: unknown }).scrollTop;
});
describe('Shorts suggestion playback integration', () => {
  it('pauses all videos on a suggestion and continues to the correct video', async () => {
    // First people rail sits after video-2 → timeline index 3 under the live discovery budget.
    await render(); activate(3);
    expect(host.querySelector('[data-suggestions]')?.getAttribute('data-active')).toBe('true');
    expect(host.querySelector('[data-player][data-active="true"]')).toBeNull();
    expect(host.querySelector('[data-player="video-3"]')?.getAttribute('data-next')).toBe('true');
    act(() => (host.querySelector('[data-suggestions]') as HTMLButtonElement).click());
    expect(mocks.scroll).toHaveBeenLastCalledWith('4');
    activate(4);
    expect(host.querySelector('[data-player="video-3"]')?.getAttribute('data-active')).toBe('true');
    expect(mocks.tokens.mock.calls.flatMap(call => call[0]).every((id: string) => id.startsWith('video-'))).toBe(true);
  });
  it('does not shift an active video when recommendations arrive late', async () => {
    mocks.enabled = false; await render(); activate(15);
    mocks.enabled = true; await render();
    expect(host.querySelector('[data-index="15"] [data-player="video-15"]')?.getAttribute('data-active')).toBe('true');
    // Every rail is AHEAD of the video being watched — how many there are is the budget's
    // business, that none of them landed behind the viewer is this test's.
    const rails = [...host.querySelectorAll('[data-kind="people"]')].map((node) => Number(node.getAttribute('data-index')));
    expect(rails.length).toBeGreaterThan(0);
    expect(rails.every((index) => index > 15)).toBe(true);
  });
  it('keeps the active slide stable when profiles are removed and resets between streams', async () => {
    await render(); activate(3); mocks.people = []; await render();
    expect(host.querySelector('[data-suggestions]')?.getAttribute('data-active')).toBe('true');
    await render('new-stream');
    expect(host.querySelector('[data-player="video-0"]')?.getAttribute('data-active')).toBe('true');
    expect(host.querySelector('[data-kind="people"]')).toBeNull();
  });
  it('pauses on community suggestions and continues to the next raw video', async () => {
    mocks.groups = mocks.people.map(person => ({ ...person, flag: '', description: '', members: 3 }));
    // First communities rail after video-5 → timeline index 7 when people also alternate.
    await render(); activate(7);
    expect(host.querySelector('[data-groups]')?.getAttribute('data-active')).toBe('true');
    expect(host.querySelector('[data-player][data-active="true"]')).toBeNull();
    act(() => (host.querySelector('[data-groups]') as HTMLButtonElement).click());
    expect(mocks.scroll).toHaveBeenLastCalledWith('8');
    activate(8); expect(host.querySelector('[data-player="video-6"]')?.getAttribute('data-active')).toBe('true');
  });
  const sponsored = (id: string) => ({ unit: { id }, placement: 'SHORTS', reasons: [], slotKey: 'SHORTS:for_you#' + id, preview: false });
  it('puts a sponsored Short in the slot the ads engine picks, as one more card', async () => {
    // Hands-free advance is off by default; turn it on so a finished ad clip can move on.
    setShortsAutoAdvance(true);
    mocks.enabled = false; mocks.ad.mockImplementation((n: number) => (n === 6 ? sponsored('unit-a') : undefined));
    await render();
    const order = [...host.querySelectorAll('[data-index]')].slice(0, 8).map((node) => node.getAttribute('data-kind'));
    expect(order).toEqual(['short', 'short', 'short', 'short', 'short', 'short', 'ad', 'short']);
    activate(6);
    expect(host.querySelector('[data-ad=unit-a]')?.getAttribute('data-active')).toBe('true');
    expect(host.querySelector('[data-player][data-active=true]')).toBeNull();
    // Its clip ended: on to the next Short, as after any Short.
    act(() => (host.querySelector('[data-ad=unit-a]') as HTMLButtonElement).click());
    expect(mocks.scroll).toHaveBeenLastCalledWith('7');
    setShortsAutoAdvance(false);
  });
  it('never puts an ad behind the viewer, and never moves the video being watched', async () => {
    mocks.enabled = false; await render(); activate(10);
    // The inventory arrives late with slots both behind and ahead of the viewer.
    mocks.ad.mockImplementation((n: number) => (n === 4 ? sponsored('behind') : n === 13 ? sponsored('ahead') : undefined));
    await render();
    // Far cards render as empty slots, so the ads are found by kind and position: one, ahead.
    const ads = [...host.querySelectorAll('[data-kind="ad"]')].map((node) => Number(node.getAttribute('data-index')));
    expect(ads).toEqual([13]);
    expect(host.querySelector('[data-index="10"] [data-player="video-10"]')?.getAttribute('data-active')).toBe('true');
  });
  it('leaves an ad slot unused where a suggestion rail already is', async () => {
    mocks.ad.mockImplementation(() => sponsored('everywhere'));
    await render();
    for (const rail of host.querySelectorAll('[data-kind="people"]')) {
      expect(rail.nextElementSibling?.getAttribute('data-kind')).not.toBe('ad');
    }
  });
  it('keeps the platform scroll reveal off every Short card, so nothing slides under a tap', async () => {
    await render();
    const feed = host.querySelector('[role="feed"]')!;
    expect(feed.getAttribute('data-motion')).toBe('off');
  });
  it('does not insert suggestions for an anonymous viewer', async () => {
    mocks.viewer = undefined; await render();
    expect(host.querySelector('[data-kind="people"]')).toBeNull();
  });
});
describe('Shorts playback tokens', () => {
  it('keeps earlier in-flight authorizations during rapid swipes', async () => {
    mocks.enabled = false;
    const requests: { ids: string[]; resolve: (tokens: object) => void }[] = [];
    mocks.tokens.mockImplementation((ids: string[]) => new Promise(resolve => requests.push({ ids, resolve })));
    await render();
    activate(12);
    expect(requests).toHaveLength(2);
    await act(async () => { requests[0].resolve(Object.fromEntries(requests[0].ids.map(id => [id, { sig: 'first', exp: 9999999999 }]))); });
    activate(0);
    expect(host.querySelector('[data-player="video-0"]')?.getAttribute('data-token')).toBe('first');
    expect(requests).toHaveLength(2);
    expect(host.querySelectorAll('[data-player]').length).toBeLessThanOrEqual(3);
    await act(async () => { requests[1].resolve({}); });
  });
  // Every mint is a Worker request with a block check against the database, rate-limited per
  // viewer: asking only for the card that had just entered the window was one per swipe.
  it('mints a page ahead in one request, so the swipes that follow need none', async () => {
    mocks.enabled = false;
    await render();
    expect(mocks.tokens).toHaveBeenCalledTimes(1);
    expect(mocks.tokens.mock.calls[0][0]).toEqual(Array.from({ length: 13 }, (_, i) => 'video-' + i));
    for (const index of [1, 2, 3, 4, 5, 6, 7]) activate(index);
    expect(mocks.tokens).toHaveBeenCalledTimes(1);
    // video-13 is now within reach of the active card and has no token: the next page's worth.
    activate(8);
    expect(mocks.tokens).toHaveBeenCalledTimes(2);
    expect(mocks.tokens.mock.calls[1][0]).toEqual(Array.from({ length: 8 }, (_, i) => 'video-' + (13 + i)));
  });
  // The Worker pre-warms the first file of the card on screen and the one after it while the
  // tokens travel back — named apart, so the feed order above (and its test) stays untouched.
  it('names the active card and the next one to warm, only when the request carries them', async () => {
    mocks.enabled = false;
    await render();
    expect(mocks.tokens.mock.calls[0]).toEqual([Array.from({ length: 13 }, (_, i) => 'video-' + i), ['video-0', 'video-1']]);
    for (const index of [1, 2, 3, 4, 5, 6, 7, 8]) activate(index);
    // The page-ahead request: the viewer's card and the next already hold tokens, so nothing to warm.
    expect(mocks.tokens.mock.calls[1][1]).toEqual([]);
  });
});
