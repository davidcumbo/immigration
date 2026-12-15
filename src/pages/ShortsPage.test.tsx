// @vitest-environment jsdom
import React, { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The Shorts surface: the tab already showing stays as it is (tapping it used to throw the
 * feed away for a new one), and the platform's route spring never moves this page.
 */
const mocks = vi.hoisted(() => ({
  mounts: [] as string[],
  pathsConfig: vi.fn(() => ({ config: { paths_enabled: true, contextual_paths_enabled: true }, known: true })),
}));

vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../hooks/usePaths', () => ({ usePathsConfigState: mocks.pathsConfig }));
vi.mock('../lib/shortsClient', async () => {
  const { DEFAULT_SHORTS_CONFIG } = await vi.importActual<typeof import('../lib/shortsConfig')>('../lib/shortsConfig');
  return {
    fetchShortsConfig: vi.fn(async () => DEFAULT_SHORTS_CONFIG),
    fetchShortById: vi.fn(async () => null),
    fetchForYouFeed: vi.fn(async () => []),
    fetchFollowingFeed: vi.fn(async () => []),
  };
});
vi.mock('../components/shorts/ShortsFeed', () => ({
  ShortsFeed: ({ surface }: { surface: string }) => {
    useEffect(() => { mocks.mounts.push(surface); }, []);
    return <div data-feed={surface} />;
  },
}));

import { ShortsPage } from './ShortsPage';
import { resetShortsImmersive } from '../lib/shortsImmersive';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
const tab = (name: string) => [...host.querySelectorAll('button')].find((node) => node.textContent === name)!;

beforeEach(async () => {
  mocks.mounts = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/shorts']}>
          <Routes><Route path="/shorts" element={<ShortsPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resetShortsImmersive();
});

describe('Shorts page', () => {
  it('asks for the Paths settings with the page, not when the first card is drawn', () => {
    expect(mocks.pathsConfig).toHaveBeenCalled();
    expect(readSource('src/pages/ShortsPage.tsx')).toContain('usePathsConfigState();');
  });

  it('opts the whole surface out of the route spring and scroll reveals', () => {
    expect((host.firstElementChild as HTMLElement).getAttribute('data-motion')).toBe('off');
  });

  it('marks the document immersive so the Short fills to the phone top without the status bar', () => {
    expect(document.documentElement.dataset.shortsImmersive).toBe('1');
    expect(readSource('src/pages/ShortsPage.tsx')).toContain('useShortsImmersive()');
  });

  it('is not slid by the main container easing its padding away on the way in (App.tsx)', () => {
    // Measured: entering /shorts from another page eased the Navbar's 2rem away over 0.3s,
    // and every control moved 32px under the finger.
    const app = readSource('src/App.tsx');
    // /compose is also bare Notes chrome — same no-slide rule as Shorts.
    expect(app).toContain('!isShortsRoute && !isComposeRoute && "transition-all duration-300"');
    expect(app).not.toContain('"flex-grow relative transition-all duration-300"');
  });

  it('paints edge-to-edge so Layout paper cannot form a pale bottom bar', () => {
    const page = readSource('src/pages/ShortsPage.tsx');
    const app = readSource('src/App.tsx');
    expect(page).toContain('fixed inset-0');
    expect(page).not.toContain('h-[100dvh]');
    // Main must not reserve FAB clearance on Shorts (that padding was the pale strip).
    expect(app).toContain('!isBareRoute && !isShortsRoute && "pb-[calc(1.25rem+44px+0.5rem+env(safe-area-inset-bottom))] md:pb-0"');
    expect(app).toContain('(isBareRoute || isShortsRoute || isConversationChat || isJourneyPanfiloStage) ? \'bg-transparent\' : \'bg-background\'');
  });

  it('keeps the feed being watched when the tab already showing is tapped', () => {
    expect(mocks.mounts).toEqual(['for_you']);
    act(() => tab('Para ti').click());
    expect(mocks.mounts).toEqual(['for_you']);

    act(() => tab('A seguir').click());
    expect(mocks.mounts).toEqual(['for_you', 'following']);
    act(() => tab('A seguir').click());
    expect(mocks.mounts).toEqual(['for_you', 'following']);
    expect(tab('A seguir').getAttribute('aria-pressed')).toBe('true');
  });
});
