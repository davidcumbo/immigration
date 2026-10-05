// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePeopleSuggestionFrequency } from './usePeopleSuggestionFrequency';
import { queryKeys } from '../lib/queryKeys';
import { markPeopleSuggestionsSeen, peopleSuggestionDay } from '../lib/peopleSuggestions';

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../lib/recommendations/accompany', () => ({ fetchDailyAccompanyCount: mocks.fetch }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let client: QueryClient, root: ReturnType<typeof createRoot>, host: HTMLDivElement;
let current: ReturnType<typeof usePeopleSuggestionFrequency>;
function Probe({ viewer = 'alice', enabled = true }: { viewer?: string; enabled?: boolean }) {
  current = usePeopleSuggestionFrequency(viewer, 100, enabled); return null;
}
function render(viewer = 'alice', enabled = true) {
  act(() => root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe, { viewer, enabled }))));
}
async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(25); });
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 8, 28, 12));
  sessionStorage.clear(); mocks.fetch.mockReset(); mocks.fetch.mockResolvedValue(0);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); client.clear(); host.remove(); vi.useRealTimers(); });
describe('daily people suggestion integration', () => {
  it('reads the authenticated viewer day, and keeps visible rails after marking exposure', async () => {
    render(); await settle();
    const day = peopleSuggestionDay();
    expect(mocks.fetch).toHaveBeenCalledWith('alice', day.start, day.end);
    expect(current).toEqual({ addedToday: 0, enabled: true });
    markPeopleSuggestionsSeen('alice'); render(); await settle();
    expect(current.enabled).toBe(true);
  });
  it('updates after the existing follow/unfollow recommendation invalidation', async () => {
    render(); await settle(); mocks.fetch.mockResolvedValue(5);
    await act(async () => { await client.invalidateQueries({ queryKey: queryKeys.recommendations.all }); });
    await settle(); expect(current.addedToday).toBe(5);
  });
  it('does not reuse another account data, and starts a fresh count at midnight', async () => {
    render(); await settle(); mocks.fetch.mockResolvedValue(2);
    render('bob'); await settle(); expect(current.addedToday).toBe(2);
    expect(mocks.fetch.mock.calls.at(-1)?.[0]).toBe('bob');
    mocks.fetch.mockResolvedValue(0); vi.setSystemTime(new Date(2026, 8, 29, 0, 1));
    act(() => window.dispatchEvent(new Event('focus'))); await settle(); await settle();
    expect(mocks.fetch.mock.calls.at(-1)).toEqual(['bob', peopleSuggestionDay().start, peopleSuggestionDay().end]);
    expect(current.addedToday).toBe(0);
  });
  it('does not interpret a failed count as zero or query when disabled', async () => {
    render('alice', false); await settle(); expect(mocks.fetch).not.toHaveBeenCalled();
    mocks.fetch.mockRejectedValue(new Error('unavailable'));
    render(); await settle(); await settle(); expect(current.addedToday).toBeNull();
  });
});
