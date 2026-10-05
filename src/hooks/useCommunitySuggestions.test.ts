// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCommunitySuggestions } from './useCommunitySuggestions';
import { queryKeys } from '../lib/queryKeys';

const mocks = vi.hoisted(() => ({
  viewerId: 'viewer' as string | undefined,
  members: [] as string[], membershipError: false,
  recommendations: vi.fn(), insert: vi.fn(), dismiss: vi.fn(), toast: vi.fn(), signal: vi.fn(),
}));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ session: mocks.viewerId ? { user: { id: mocks.viewerId } } : null }) }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.toast }) }));
vi.mock('../lib/recommendations/client', () => ({ fetchRecommendations: mocks.recommendations, markNotInterested: mocks.dismiss }));
vi.mock('../lib/recommendations/signals', () => ({ recordRecEvent: mocks.signal }));
vi.mock('../lib/supabase', () => ({ supabase: { from: () => ({
  select: () => ({ eq: () => ({ limit: async () => ({
    data: mocks.members.map((group_id) => ({ group_id })),
    count: mocks.members.length, error: mocks.membershipError ? new Error('unavailable') : null,
  }) }) }),
  insert: mocks.insert,
}) } }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let client: QueryClient, root: ReturnType<typeof createRoot>, host: HTMLDivElement;
let current: ReturnType<typeof useCommunitySuggestions>;
function Probe() { current = useCommunitySuggestions(); return null; }
async function until(predicate: () => boolean) {
  for (let i = 0; i < 100; i++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    if (predicate()) return;
  }
  throw new Error('Hook did not settle');
}
async function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe))));
  await until(() => !current.loading);
}
beforeEach(() => {
  vi.clearAllMocks(); mocks.viewerId = 'viewer'; mocks.members = ['joined']; mocks.membershipError = false;
  mocks.recommendations.mockResolvedValue({ surface: 'communities', personalized: true,
    items: ['first', 'joined', 'last'].map((id) => ({ id, reason: 'country', score: 1, display: { name: id } })) });
  mocks.insert.mockImplementation(async ({ group_id }: { group_id: string }) => { mocks.members.push(group_id); return { error: null }; });
  mocks.dismiss.mockResolvedValue(undefined);
});
afterEach(() => { act(() => root?.unmount()); client?.clear(); host?.remove(); });
describe('community recommendation data and actions', () => {
  it('uses the algorithm in order, filters memberships and caches per viewer', async () => {
    await mount();
    expect(mocks.recommendations).toHaveBeenCalledWith('communities', 50);
    expect(current.communities.map((g) => g.id)).toEqual(['first', 'last']);
    expect(current.joinedCount).toBe(1);
    expect(client.getQueryData(queryKeys.recommendations.surface('other', 'communities', 50))).toBeUndefined();
  });
  it('does not fetch suggestions for anonymous visitors', async () => {
    mocks.viewerId = undefined; await mount();
    expect(mocks.recommendations).not.toHaveBeenCalled();
    expect(current.communities).toEqual([]);
  });
  it('persists membership before removing a suggestion and records the real join', async () => {
    await mount();
    act(() => current.join('first'));
    await until(() => !current.busy && !current.communities.some((g) => g.id === 'first'));
    expect(mocks.insert).toHaveBeenCalledWith({ group_id: 'first', user_id: 'viewer' });
    expect(mocks.signal).toHaveBeenCalledWith({ type: 'community_join', kind: 'community', id: 'first' }, 'communities');
  });
  it('keeps the suggestion and reports errors when joining fails', async () => {
    mocks.insert.mockResolvedValue({ error: new Error('membership denied') }); await mount();
    act(() => current.join('first'));
    await until(() => mocks.toast.mock.calls.length > 0 && !current.busy);
    expect(current.communities.some((g) => g.id === 'first')).toBe(true);
    expect(mocks.signal).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith('toastErrJoinGroup', 'error');
  });
  it('uses persistent algorithm feedback to dismiss a community', async () => {
    await mount(); act(() => current.dismiss('last'));
    await until(() => !current.communities.some((g) => g.id === 'last'));
    expect(mocks.dismiss).toHaveBeenCalledWith('entity', 'last', 'community');
    expect(current.communities.map((g) => g.id)).toEqual(['first']);
  });
  it('does not treat an unknown membership count as a new user', async () => {
    mocks.membershipError = true; await mount();
    expect(current.joinedCount).toBeNull();
  });
});
