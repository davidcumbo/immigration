// @vitest-environment jsdom
/**
 * PROOF B (runtime): strip stays mounted with frozen posters after a late empty filter.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShortFeedItem } from '../../lib/shortsClient';

const mocks = vi.hoisted(() => ({
  shorts: [] as ShortFeedItem[],
  sessionBlocked: new Set<string>(),
  knownBlocked: new Set<string>(),
  mayFetch: true,
  waiting: false,
}));

vi.mock('../../lib/supabase', () => ({ supabase: {}, AUTH_STORAGE_KEY: 'test-auth' }));
vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, language: 'pt' }),
}));
vi.mock('../../lib/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'viewer' } } }),
}));
vi.mock('../../hooks/useHomeStripsGate', () => ({
  useHomeStripsGate: () => ({ mayFetch: mocks.mayFetch, waiting: mocks.waiting }),
}));
vi.mock('../../hooks/useSessionBlocks', () => ({
  useSessionBlocks: () => mocks.sessionBlocked,
}));
vi.mock('../../hooks/useKnownStoryBlocks', () => ({
  useKnownStoryBlocks: () => mocks.knownBlocked,
}));
vi.mock('../../lib/viralShortsRowFill', () => ({
  loadViralShortsRow: vi.fn(async () => mocks.shorts),
}));
vi.mock('../../lib/shortsClient', async () => {
  const actual = await vi.importActual<typeof import('../../lib/shortsClient')>('../../lib/shortsClient');
  return {
    ...actual,
    fetchPlaybackTokens: vi.fn(async () => ({})),
    isPlaybackTokenUsable: () => false,
  };
});
vi.mock('../../lib/shortsFeedOrder', async () => {
  const actual = await vi.importActual<typeof import('../../lib/shortsFeedOrder')>('../../lib/shortsFeedOrder');
  return {
    ...actual,
    // Stable order in tests — freeze behaviour is what we assert.
    orderViralShortsRail: <T,>(items: T[]) => items.slice(),
  };
});

import { ViralShortsRow } from './ViralShortsRow';

const short = (id: string, author = `author-${id}`): ShortFeedItem => ({
  id,
  author_user_id: author,
  caption: id,
  poster_path: `p/${id}`,
  video_path: `v/${id}`,
  duration_seconds: 10,
  views_count: 1,
  likes_count: 0,
  comments_count: 0,
  published_at: '2026-01-01T00:00:00Z',
  business_page_id: null,
  page_name: null,
  page_logo_url: null,
  page_category: null,
} as ShortFeedItem);

function mount(ui: React.ReactElement) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
  return {
    host,
    client,
    async settle() {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
    },
    unmount() {
      act(() => root.unmount());
      host.remove();
      client.clear();
    },
  };
}

describe('ViralShortsRow freeze (PROOF B)', () => {
  beforeEach(() => {
    mocks.shorts = [short('a'), short('b'), short('c')];
    mocks.sessionBlocked = new Set();
    mocks.knownBlocked = new Set();
    mocks.mayFetch = true;
    mocks.waiting = false;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('keeps the strip after a late block filter empties every poster', async () => {
    const onSelect = vi.fn();
    const view = mount(<ViralShortsRow enabled onSelect={onSelect} />);
    await view.settle();
    // Seed the query cache the way the row reads it.
    act(() => {
      view.client.setQueryData(['shorts-viral-row'], mocks.shorts);
    });
    await view.settle();
    // Row painted: horizontal rail shell is present (caption text is i18n keys in this harness).
    expect(view.host.querySelector('.relative')).not.toBeNull();
    const beforeHtml = view.host.innerHTML;
    expect(beforeHtml.length).toBeGreaterThan(80);

    // Late filter: every author blocked → live list empty; freeze must keep posters.
    mocks.sessionBlocked = new Set(['author-a', 'author-b', 'author-c']);
    act(() => {
      view.client.setQueryData(['shorts-viral-row'], [...mocks.shorts]);
    });
    await view.settle();

    expect(view.host.innerHTML.length).toBeGreaterThan(80);
    // Row did not collapse to null (empty:hidden / return null).
    expect(view.host.querySelector('.relative')).not.toBeNull();
    view.unmount();
  });
});
