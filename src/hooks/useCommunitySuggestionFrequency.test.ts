// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCommunitySuggestionFrequency } from './useCommunitySuggestionFrequency';
import { queryKeys } from '../lib/queryKeys';
import { markCommunitySuggestionsSeen } from '../lib/communitySuggestions';
import { UNKNOWN_DISCOVERY_PROFILE } from '../lib/discovery/types';
import { __resetDiscoverySessionForTest } from '../lib/discovery/sessionState';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), config: vi.fn() }));
vi.mock('../lib/discovery/client', () => ({ fetchDiscoveryProfile: mocks.profile }));
vi.mock('../lib/recommendations/client', () => ({ fetchRecConfig: mocks.config }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const resolved = (overrides = {}) => ({
  ...UNKNOWN_DISCOVERY_PROFILE,
  accompanying: 40,
  communities: 6,
  addedToday: 0,
  joinedToday: 0,
  resolved: true,
  ...overrides,
});

let client: QueryClient, root: ReturnType<typeof createRoot>, host: HTMLDivElement;
let current: ReturnType<typeof useCommunitySuggestionFrequency>;
function Probe({ viewer = 'alice', enabled = true }: { viewer?: string; enabled?: boolean }) {
  current = useCommunitySuggestionFrequency(viewer, enabled); return null;
}
function render(viewer = 'alice', enabled = true) {
  act(() => root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe, { viewer, enabled }))));
}
async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(25); });
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 8, 28, 12));
  sessionStorage.clear(); __resetDiscoverySessionForTest();
  mocks.profile.mockReset(); mocks.profile.mockResolvedValue(resolved());
  mocks.config.mockReset(); mocks.config.mockResolvedValue({ enabled: true, learning: true, surfaces: {} });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); client.clear(); host.remove(); vi.useRealTimers(); });

describe('community rail frequency, from the discovery budget', () => {
  it('asks once for this viewer, and keeps visible rails after marking exposure', async () => {
    render(); await settle();
    expect(mocks.profile).toHaveBeenCalledWith('alice');
    expect(current.enabled).toBe(true);
    expect(current.budget.reasons).not.toContain('acted_today');
    markCommunitySuggestionsSeen('alice'); render(); await settle();
    expect(current.enabled).toBe(true);
  });

  // A refreshed answer is seen through the budget it feeds: many joins today ease the ask off.
  it('updates after the existing join/leave recommendation invalidation', async () => {
    render(); await settle();
    mocks.profile.mockResolvedValue(resolved({ joinedToday: 10 }));
    await act(async () => { await client.invalidateQueries({ queryKey: queryKeys.recommendations.all }); });
    await settle();
    expect(mocks.profile).toHaveBeenCalledTimes(2);
    expect(current.budget.reasons).toContain('acted_today');
  });

  it('does not reuse another account\'s answer, and starts a fresh day at midnight', async () => {
    render(); await settle();
    mocks.profile.mockResolvedValue(resolved({ joinedToday: 10 }));
    render('bob'); await settle();
    expect(current.budget.reasons).toContain('acted_today');
    expect(mocks.profile.mock.calls.at(-1)?.[0]).toBe('bob');
    mocks.profile.mockResolvedValue(resolved({ joinedToday: 0 }));
    vi.setSystemTime(new Date(2026, 8, 29, 0, 1));
    act(() => window.dispatchEvent(new Event('focus'))); await settle(); await settle();
    expect(current.budget.reasons).not.toContain('acted_today');
  });

  it('does not read a failed answer as zero, and asks nothing while disabled', async () => {
    render('alice', false); await settle();
    expect(mocks.profile).not.toHaveBeenCalled();
    mocks.profile.mockResolvedValue(UNKNOWN_DISCOVERY_PROFILE);
    render(); await settle(); await settle();
    // Zeros would read as "in no group" (network_empty); unknown is the neutral baseline.
    expect(current.budget.reasons).toEqual(['neutral']);
    expect(current.enabled).toBe(true);
  });

  it('shares one read with the people rail instead of counting twice', async () => {
    render(); await settle();
    // Both rails and the feed's mix read the same cached answer: the richer cadence costs
    // fewer requests than the two daily counts it replaced.
    expect(mocks.profile).toHaveBeenCalledTimes(1);
  });
});
