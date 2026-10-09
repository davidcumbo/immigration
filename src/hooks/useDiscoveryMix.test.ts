// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDiscoveryMix, type DiscoveryMix } from './useDiscoveryMix';
import { UNKNOWN_DISCOVERY_PROFILE } from '../lib/discovery/types';
import { __resetDiscoverySessionForTest } from '../lib/discovery/sessionState';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), config: vi.fn() }));
vi.mock('../lib/discovery/client', () => ({ fetchDiscoveryProfile: mocks.profile }));
vi.mock('../lib/recommendations/client', () => ({ fetchRecConfig: mocks.config }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const post = (id: string) => ({ id, type: 'post', authorUserId: 'stranger' });

let client: QueryClient, root: ReturnType<typeof createRoot>, host: HTMLDivElement;
let current: DiscoveryMix;
function Probe({ items, generation }: { items: any[]; generation: number | null }) {
  current = useDiscoveryMix({ viewerId: 'alice', enabled: true, items, generation });
  return null;
}
function render(items: any[], generation: number | null) {
  act(() => root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe, { items, generation }))));
}
async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(25); });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 9, 12));
  sessionStorage.clear();
  __resetDiscoverySessionForTest();
  mocks.profile.mockReset();
  mocks.profile.mockResolvedValue({ ...UNKNOWN_DISCOVERY_PROFILE, accompanying: 3, communities: 1, followedComplete: true, resolved: true });
  mocks.config.mockReset();
  mocks.config.mockResolvedValue({ enabled: true, learning: true, surfaces: {} });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); client.clear(); host.remove(); vi.useRealTimers(); });

describe('the discovery planners live exactly as long as the feed does', () => {
  it('keeps the same planners when the first item disappears but the feed is the same feed', async () => {
    // A reader blocks the author of the first post: it is filtered out, so the first item
    // changes. That is the same feed — re-deciding every block on screen would move content
    // the reader is looking at.
    render([post('a'), post('b'), post('c')], 101);
    await settle();
    const { planner, mixer, router } = current;
    render([post('b'), post('c')], 101);
    expect(current.planner).toBe(planner);
    expect(current.mixer).toBe(mixer);
    expect(current.router).toBe(router);
  });

  it('starts from a clean sheet when the feed itself is new (a refresh)', async () => {
    render([post('a'), post('b')], 101);
    await settle();
    const { planner } = current;
    render([post('x'), post('a'), post('b')], 202);
    expect(current.planner).not.toBe(planner);
  });

  it('keeps the planners when a page is appended underneath', async () => {
    render([post('a'), post('b')], 101);
    await settle();
    const { planner } = current;
    render([post('a'), post('b'), post('c'), post('d')], 101);
    expect(current.planner).toBe(planner);
  });

  it('does not personalize while the engine\'s config has not arrived', () => {
    // Unknown is not "allowed": before rec_get_config answers, nothing is reordered or labelled.
    mocks.config.mockImplementation(() => new Promise(() => {}));
    render([post('a')], 101);
    expect(current.classifies).toBe(false);
  });
});
