// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../lib/queryKeys';
import type { AccompanyStatus } from '../lib/recommendations/accompany';

/**
 * The seed a list hands its buttons (a Shorts row's `viewer_following`) is that card's own
 * answer. The Home and viral rows carry the Worker's cached viewer vector, up to ten minutes
 * old, so the seed must never become what the author's profile button or a search row
 * believes without asking the database (review of 2026-10-23).
 */
const io = vi.hoisted(() => ({
  status: vi.fn<(userId: string) => Promise<AccompanyStatus>>(async () => ({ following: true })),
  follow: vi.fn<(userId: string) => Promise<void>>(async () => undefined),
}));

vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'viewer' }, access_token: 'tok' } }) }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock('../lib/similarAfterAccompany', () => ({ openSimilarAfterAccompany: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { from: vi.fn() } }));
vi.mock('../lib/recommendations/accompany', () => ({
  fetchAccompanyStatus: io.status,
  fetchAccompanyStatusBatch: vi.fn(async () => ({})),
  followUser: io.follow,
  unfollowUser: vi.fn(async () => undefined),
  seedAccompanyStatuses: vi.fn(),
}));
vi.mock('../lib/recommendations/signals', () => ({ recordRecEvent: vi.fn() }));
vi.mock('../lib/discovery/sessionState', () => ({ isDiscoverySurface: () => false, recordDiscoveryEngagement: vi.fn() }));

import { useAccompanyRelationship, type UseAccompanyRelationshipResult } from './useAccompanyRelationship';

const AUTHOR = 'author';
const KEY = queryKeys.accompany.status('viewer', AUTHOR);

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let client: QueryClient;
/** What each control answered on its latest render: a Short card (seeded) or a profile button (asks). */
const answers: Record<string, UseAccompanyRelationshipResult> = {};

function Control({ name, seed }: { name: string; seed?: AccompanyStatus }) {
  answers[name] = useAccompanyRelationship(AUTHOR, 'profile', { includeCounts: false, seed });
  return null;
}

async function render(children: ReactNode) {
  await act(async () => { root.render(<QueryClientProvider client={client}>{children}</QueryClientProvider>); });
}
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  io.status.mockClear();
  io.follow.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => { act(() => root.unmount()); client.clear(); host.remove(); });

describe('a seeded control (a Shorts row)', () => {
  it('shows the row\'s answer, asks the database nothing and writes nothing under the shared key', async () => {
    await render(<Control name="card" seed={{ following: false }} />);
    await settle();
    expect(answers.card.isAccompanying).toBe(false);
    expect(io.status).not.toHaveBeenCalled();
    expect(client.getQueryData(KEY)).toBeUndefined();
  });

  it('never decides for a control that asks: the profile button reads the database, and that answer then wins on the row too', async () => {
    await render(<><Control name="card" seed={{ following: false }} /><Control name="profile" /></>);
    await settle();
    expect(io.status).toHaveBeenCalledTimes(1);
    expect(io.status).toHaveBeenCalledWith(AUTHOR);
    expect(answers.profile.isAccompanying).toBe(true);
    expect(answers.card.isAccompanying).toBe(true);
    expect(client.getQueryData(KEY)).toEqual({ following: true });
  });

  it('a follow made on the row is written under the shared key, so every control answers it', async () => {
    await render(<Control name="card" seed={{ following: false }} />);
    await act(async () => { await answers.card.accompany(); });
    await settle();
    expect(io.follow).toHaveBeenCalledWith(AUTHOR);
    expect(answers.card.isAccompanying).toBe(true);
    expect(client.getQueryData(KEY)).toEqual({ following: true });
    expect(io.status).not.toHaveBeenCalled();
  });
});
