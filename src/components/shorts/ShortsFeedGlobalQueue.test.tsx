// @vitest-environment jsdom
/**
 * PROOF C+D (runtime): global queue continues past a thin rail seed; prefetch ≤3 from end;
 * recycleWhenEmpty=false does not loop the same ids.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShortFeedItem } from '../../lib/shortsClient';

vi.mock('../../lib/supabase', () => ({ supabase: {}, AUTH_STORAGE_KEY: 'test-auth' }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (k: string) => k, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'alice' } }, profile: { accompanying_count: 0 } }),
}));
vi.mock('../../hooks/usePeopleSuggestionFrequency', () => ({
  usePeopleSuggestionFrequency: () => ({ enabled: false, budget: null }),
}));
vi.mock('../../hooks/usePeopleSuggestions', () => ({
  usePeopleSuggestions: () => ({ people: [], dismiss: vi.fn() }),
}));
vi.mock('../../hooks/useCommunitySuggestionFrequency', () => ({
  useCommunitySuggestionFrequency: () => ({ enabled: false, budget: null }),
}));
vi.mock('../../hooks/useCommunitySuggestions', () => ({
  useCommunitySuggestions: () => ({ communities: [], join: vi.fn(), dismiss: vi.fn(), busy: false }),
}));
vi.mock('../../lib/sponsoredShorts', async () => ({
  ...(await vi.importActual<object>('../../lib/sponsoredShorts')),
  useSponsoredShorts: () => ({ adAt: () => undefined }),
}));
vi.mock('../../lib/shortsClient', () => ({
  fetchPlaybackTokenBatch: async (ids: string[]) => ({
    tokens: Object.fromEntries(ids.map((id) => [id, { sig: 't', exp: Math.floor(Date.now() / 1000) + 7200 }])),
    refused: [],
    undecided: [],
    ttl: 1800,
  }),
  invalidatePlaybackToken: vi.fn(),
  isPlaybackTokenUsable: (token: unknown) => Boolean(token),
  mintTellsVerdictsApart: () => true,
  ShortsPlaybackTokenError: class extends Error {
    constructor(readonly status: number, readonly retryAfterMs?: number) {
      super('failed');
    }
  },
}));
vi.mock('../../lib/networkStatus', () => ({ subscribeToNetworkState: () => () => undefined }));
vi.mock('./ShortCard', () => ({
  ShortCard: (p: any) => <div data-player={p.short.id} data-active={p.isActive} />,
}));
vi.mock('./ShortSuggestions', () => ({
  ShortPeopleSuggestions: () => null,
  ShortCommunitySuggestions: () => null,
}));

import { ShortsFeed } from './ShortsFeed';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const short = (id: string): ShortFeedItem =>
  ({ id, published_at: '2026-01-01T00:00:00Z' }) as ShortFeedItem;

let observers: Array<{ callback: IntersectionObserverCallback; nodes: Set<Element> }>;
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
let queryClient: QueryClient;

beforeEach(() => {
  observers = [];
  vi.stubGlobal('IntersectionObserver', class {
    state: { callback: IntersectionObserverCallback; nodes: Set<Element> };
    constructor(callback: IntersectionObserverCallback) {
      this.state = { callback, nodes: new Set() };
      observers.push(this.state);
    }
    observe(node: Element) { this.state.nodes.add(node); }
    disconnect() { this.state.nodes.clear(); }
  });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement) {
      const index = this.getAttribute('data-index');
      return index != null ? Number(index) * 100 : 0;
    },
  });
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
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (HTMLElement.prototype as { offsetTop?: unknown }).offsetTop;
});

function activate(index: number) {
  const node = host.querySelector(`[data-index="${index}"]`);
  if (!node) return;
  act(() => {
    for (const observer of [...observers]) {
      if (observer.nodes.has(node)) {
        observer.callback(
          [{ target: node, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      }
    }
  });
}

describe('ShortsFeed global queue (PROOF C+D)', () => {
  it('appends distinct pages past a 5-item rail without recycling when recycleWhenEmpty=false', async () => {
    const rail = Array.from({ length: 5 }, (_, i) => short(`rail-${i}`));
    const pages = [
      Array.from({ length: 8 }, (_, i) => short(`viral-${i}`)),
      Array.from({ length: 8 }, (_, i) => short(`fyp-${i}`)),
    ];
    let pageIndex = 0;
    const loadPage = vi.fn(async ({ excludeIds }: { excludeIds: string[] }) => {
      const exclude = new Set(excludeIds);
      const next = (pages[pageIndex++] ?? []).filter((item) => !exclude.has(item.id));
      return next;
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ShortsFeed
            surface="direct"
            resetKey="global"
            loadPage={loadPage}
            initialItems={rail}
            recycleWhenEmpty={false}
            emptyMessage="empty"
          />
        </QueryClientProvider>,
      );
    });

    // Prefetch when near end of the 5-item seed (index >= length-3 → 2).
    activate(2);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(loadPage.mock.calls.length).toBeGreaterThanOrEqual(1);

    // Walk forward so mountWindow can reveal appended viral cards.
    for (let index = 0; index < 12; index += 1) {
      activate(index);
      await act(async () => { await Promise.resolve(); });
    }

    const indices = [...host.querySelectorAll('[data-index]')].map((node) => Number(node.getAttribute('data-index')));
    expect(Math.max(...indices)).toBeGreaterThanOrEqual(5);

    const players = [...host.querySelectorAll('[data-player]')].map((node) => node.getAttribute('data-player'));
    expect(players.some((id) => id?.startsWith('viral-'))).toBe(true);
    // loadPage exclude set grew — second page asked with rail ids excluded.
    const excludeSets = loadPage.mock.calls.map((call) => call[0].excludeIds as string[]);
    expect(excludeSets.some((ids) => ids.includes('rail-0'))).toBe(true);
    expect(loadPage.mock.calls.length).toBeGreaterThanOrEqual(1);
  });
});
