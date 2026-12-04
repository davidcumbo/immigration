// @vitest-environment jsdom
/**
 * The two suggestion rails on a Home cold open — people and communities — and what they cost
 * the database.
 *
 * Feed people tiles are avatar+name only (no Acompanhar). This harness still mounts a row of
 * AccompanyButton next to the people rail so accompany race tests keep a real control. Only the
 * network is fake; anything else comes back as an error and is counted. rec_surface_people never
 * offers an account the viewer accompanies and rec_surface_communities never a group they are in,
 * so neither rail needs a second read: no status batch, no per-card status, no membership read.
 *
 * And a list's answer never undoes a follow the viewer has just tapped, and a status read that
 * fails is not asked again by retries or remounts.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider, type DefaultOptions } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const VIEWER = 'aaaaaaaa-0000-4000-8000-000000000001';

const net = vi.hoisted(() => ({
  rpc: [] as Array<{ name: string; args: Record<string, unknown> }>,
  /** Surfaces asked through Worker GET /api/rec/suggest. */
  suggest: [] as string[],
  tables: [] as string[],
  /** Who rec_surface_people offers. */
  people: [] as string[],
  /** Whom the viewer accompanies, as the server knows it. */
  followed: new Set<string>(),
  /** Holds the people rail's answer until released (a list on its way). */
  peopleGate: null as Promise<void> | null,
  /** Releases a follow_user in flight: the server takes the follow. */
  releaseFollow: null as (() => void) | null,
  /** rec_accompany_status times out, as Postgres answers under load (an unrecognised error). */
  statusFails: false,
}));

vi.mock('../lib/freshAccessToken', () => ({
  freshAccessToken: async () => 'test-token',
}));
vi.mock('../lib/platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/platform')>();
  return { ...actual, platformUrl: (path: string) => path };
});

vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
  const url = String(input);
  if (!url.includes('/api/rec/suggest')) {
    return new Response(JSON.stringify({ error: `unexpected fetch ${url}` }), { status: 500 });
  }
  const parsed = new URL(url, 'https://immitrip.com');
  const surface = parsed.searchParams.get('surface') || '';
  net.suggest.push(surface);
  if (surface === 'people') {
    const items = net.people.filter((id) => !net.followed.has(id))
      .map((id) => ({ id, score: 1, reason: 'same_city', display: { fullName: `Person ${id}` } }));
    const body = { surface: 'people', personalized: true, items };
    if (net.peopleGate) await net.peopleGate;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (surface === 'communities') {
    const items = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6']
      .map((id) => ({ id, score: 1, reason: 'country', display: { name: `Group ${id}` } }));
    return new Response(JSON.stringify({ surface: 'communities', personalized: true, items }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response(JSON.stringify({ surface, personalized: false, items: [] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      net.rpc.push({ name, args });
      const ok = (data: unknown) => Promise.resolve({ data, error: null });
      if (name === 'rec_recommend') {
        return Promise.resolve({ data: null, error: { message: 'rec_recommend must go through /api/rec/suggest' } });
      }
      if (name === 'rec_accompany_status') {
        if (net.statusFails) {
          return Promise.resolve({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
        }
        return ok({ following: net.followed.has(String(args.p_user_id)) });
      }
      if (name === 'rec_accompany_status_batch') {
        const ids = Array.isArray(args.p_user_ids) ? (args.p_user_ids as string[]) : [];
        return ok(Object.fromEntries(ids.map((id) => [id, { following: net.followed.has(id) }])));
      }
      if (name === 'list_companions') {
        return ok(['c1', 'c2', 'c3'].map((id) => ({
          id, fullName: `Person ${id}`, username: null, avatarUrl: null, profession: null,
          createdAt: '2026-10-01T00:00:00Z', accompanying: net.followed.has(id),
        })));
      }
      if (name === 'follow_user') {
        const userId = String(args.p_user_id);
        return new Promise((resolve) => {
          net.releaseFollow = () => {
            net.followed.add(userId);
            resolve({ data: { ok: true, following: true }, error: null });
          };
        });
      }
      return Promise.resolve({ data: null, error: { message: `unexpected rpc ${name}` } });
    },
    from: (table: string) => {
      net.tables.push(table);
      const refused = { data: null, count: null, error: { message: `unexpected read of ${table}` } };
      const chain: unknown = new Proxy(() => chain, {
        get: (_target, prop) => (prop === 'then'
          ? (resolve: (value: unknown) => unknown) => Promise.resolve(refused).then(resolve)
          : () => chain),
      });
      return chain;
    },
  },
}));
vi.mock('../lib/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'aaaaaaaa-0000-4000-8000-000000000001' } }, user: { id: 'aaaaaaaa-0000-4000-8000-000000000001' } }),
}));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));
// Engagement events are a write with their own queue, not a read of these rails.
vi.mock('../lib/recommendations/signals', () => ({ recordRecEvent: vi.fn(), recordImpressions: vi.fn() }));

import { usePeopleSuggestions } from '../hooks/usePeopleSuggestions';
import { useCommunitySuggestions } from '../hooks/useCommunitySuggestions';
import { useAccompanyStatusBatch } from '../hooks/useAccompanyRelationship';
import { PeopleSuggestions } from './PeopleSuggestions';
import { CommunitySuggestions } from './CommunitySuggestions';
import { AccompanyButton } from './AccompanyButton';
import { CompanionsListSheet } from './CompanionsListSheet';
import { PEOPLE_PER_RAIL, PEOPLE_SUGGESTIONS_LIMIT } from '../lib/peopleSuggestions';
import { COMMUNITIES_PER_RAIL } from '../lib/communitySuggestions';
import { queryKeys } from '../lib/queryKeys';
import { invalidateAfterBlockChange } from '../lib/recommendations/blocking';
import { smartQueryRetry } from '../lib/queryRetry';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** Both rails, eligible, as Feed.tsx asks for them at mount and draws them at slot 0. */
function HomeRails() {
  const people = usePeopleSuggestions(true);
  const communities = useCommunitySuggestions(true);
  const peopleSlice = people.people.slice(0, PEOPLE_PER_RAIL);
  return (
    <>
      <PeopleSuggestions people={peopleSlice} onDismiss={people.dismiss} viewerId={VIEWER} />
      {/* Stand-in for the old rail CTA — feed tiles no longer carry Acompanhar. */}
      {peopleSlice.map((person) => (
        <AccompanyButton key={`acc-${person.id}`} userId={person.id} userName={person.name} />
      ))}
      <CommunitySuggestions communities={communities.communities.slice(0, COMMUNITIES_PER_RAIL)} viewerId={VIEWER}
        onDismiss={communities.dismiss} onJoin={communities.join} busy={communities.busy} />
    </>
  );
}

/** Search's people rows, as SearchPage draws them: one status batch for the whole list. */
function SearchPeople({ ids }: { ids: string[] }) {
  const awaiting = useAccompanyStatusBatch(ids);
  return <>{ids.map((id) => <AccompanyButton key={id} userId={id} userName={`Person ${id}`} awaitingList={awaiting} />)}</>;
}

let client: QueryClient;
let root: Root;
let host: HTMLDivElement;

async function settle(ms = 30) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
}

async function until(predicate: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await settle(10);
  }
  throw new Error('The rails did not settle');
}

/** Searched in the whole document: the companions sheet draws into a portal. */
function button(label: string): HTMLButtonElement | null {
  return document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

function calls(name: string): number {
  return net.rpc.filter((call) => call.name === name).length;
}

/**
 * The app's own retry policy (lib/queryClient.ts), with the waits between attempts cut short: an
 * unrecognised Supabase error is retried twice unless the query says otherwise.
 */
const APP_RETRY = { retry: smartQueryRetry, retryDelay: () => 1 };

async function mount(tree: React.ReactNode, queries: DefaultOptions['queries'] = { retry: false }) {
  client = new QueryClient({ defaultOptions: { queries, mutations: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter>{tree}</MemoryRouter></QueryClientProvider>));
}

async function mountHome() {
  await mount(<HomeRails />);
  await until(() => net.people.every((id) => button(`accompany Person ${id}`)) && host.textContent!.includes('Group g6'));
  // Anything a card would ask for after mounting has had its chance to.
  await settle(60);
}

beforeEach(() => {
  net.rpc = [];
  net.suggest = [];
  net.tables = [];
  net.people = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
  net.followed = new Set();
  net.peopleGate = null;
  net.releaseFollow = null;
  net.statusFails = false;
});

afterEach(() => {
  act(() => root?.unmount());
  client?.clear();
  host?.remove();
});

describe('Home cold open with both rails eligible', () => {
  it('asks the Worker ranking twice and nothing else: no status batch, no per-card status, no membership read', async () => {
    await mountHome();

    expect([...net.suggest].sort()).toEqual(['communities', 'people']);
    expect(calls('rec_recommend')).toBe(0);
    expect(calls('rec_accompany_status_batch')).toBe(0);
    expect(calls('rec_accompany_status')).toBe(0);
    expect(net.tables).toEqual([]);
    // Every card starts at "Acompanhar", answered by the rail itself.
    for (const id of net.people) {
      expect(client.getQueryData(queryKeys.accompany.status(VIEWER, id))).toEqual({ following: false });
    }
  });
});

describe('a list answered after a tap never undoes the follow', () => {
  it('keeps a follow tapped while the rail was being asked again', async () => {
    await mountHome();
    let releaseRail!: () => void;
    net.peopleGate = new Promise<void>((resolve) => { releaseRail = resolve; });

    // The rail is asked again and the server answers it before it takes the follow: p1 is still on it.
    act(() => { void client.invalidateQueries({ queryKey: queryKeys.recommendations.surface(VIEWER, 'people', PEOPLE_SUGGESTIONS_LIMIT) }); });
    await settle();
    await act(async () => { button('accompany Person p1')!.click(); });
    await until(() => Boolean(button('stopAccompanying Person p1')));
    releaseRail();
    await settle(60);

    expect(button('stopAccompanying Person p1')).not.toBeNull();
    expect(client.getQueryData(queryKeys.accompany.status(VIEWER, 'p1'))).toEqual({ following: true });
  });

  it('keeps a follow still on its way when the rail is asked again after the tap', async () => {
    await mountHome();
    await act(async () => { button('accompany Person p1')!.click(); });
    await until(() => Boolean(button('stopAccompanying Person p1')));

    // Asked after the tap, answered before the server took it: p1 is still on the list.
    await act(async () => { await client.invalidateQueries({ queryKey: queryKeys.recommendations.surface(VIEWER, 'people', PEOPLE_SUGGESTIONS_LIMIT) }); });
    await settle(60);
    expect(button('stopAccompanying Person p1')).not.toBeNull();
    expect(client.getQueryData(queryKeys.accompany.status(VIEWER, 'p1'))).toEqual({ following: true });

    // The server takes it; the settle reads the one status back, and it agrees.
    act(() => net.releaseFollow!());
    await until(() => calls('rec_accompany_status') === 1);
    await settle(60);
    expect(client.getQueryData(queryKeys.accompany.status(VIEWER, 'p1'))).toEqual({ following: true });
  });
});

describe('a list answered after a follow settled never undoes it either', () => {
  it('keeps a follow that settled with no button mounted, while the rail was being asked', async () => {
    // Followed from the profile page...
    await mount(<AccompanyButton userId="p1" userName="Person p1" />);
    await until(() => Boolean(button('accompany Person p1')));
    await act(async () => { button('accompany Person p1')!.click(); });
    await until(() => Boolean(button('stopAccompanying Person p1')));

    // ...then Home opens before the server has taken it: the rail is asked, and answered as of
    // before the follow — p1 is still on it, "not accompanied".
    let releaseRail!: () => void;
    net.peopleGate = new Promise<void>((resolve) => { releaseRail = resolve; });
    await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><HomeRails /></MemoryRouter></QueryClientProvider>));
    await until(() => net.suggest.includes('people'));

    // The follow settles while no button for p1 is mounted: nothing reads its status back.
    act(() => net.releaseFollow!());
    await settle(60);
    expect(button('stopAccompanying Person p1')).toBeNull();

    releaseRail();
    await until(() => Boolean(button('stopAccompanying Person p1') ?? button('accompany Person p1')));
    await settle(60);
    expect(button('stopAccompanying Person p1')).not.toBeNull();
    expect(client.getQueryData(queryKeys.accompany.status(VIEWER, 'p1'))).toEqual({ following: true });
  });
});

describe('a status read that fails in a brownout, under the app\'s retry policy', () => {
  it('costs one request per button, and none more when a button for that profile mounts again', async () => {
    net.statusFails = true;
    const tree = (shown: boolean) => (
      <QueryClientProvider client={client}><MemoryRouter>
        {shown && <AccompanyButton userId="p1" userName="Person p1" />}
      </MemoryRouter></QueryClientProvider>
    );
    await mount(<AccompanyButton userId="p1" userName="Person p1" />, APP_RETRY);
    await until(() => Boolean(button('accompany Person p1')));
    await settle(80);
    expect(calls('rec_accompany_status')).toBe(1);

    // Another screen, then back: well within the status's ten minutes.
    await act(async () => root.render(tree(false)));
    await act(async () => root.render(tree(true)));
    await settle(80);
    expect(calls('rec_accompany_status')).toBe(1);
    expect(button('accompany Person p1')).not.toBeNull();
  });
});

describe('a block made while the rails are on screen', () => {
  const ranking = () => [...net.suggest].sort();

  it('costs the rails\' own refetch, which seeds their cards again — not one status read per card', async () => {
    await mountHome();
    net.rpc = [];
    net.suggest = [];

    // A post author elsewhere on the Home is blocked, as UserActionMenu does after block_user.
    act(() => invalidateAfterBlockChange(client, VIEWER, 'feed-author'));
    await settle(120);

    expect(ranking()).toEqual(['communities', 'people']);
    expect(calls('rec_accompany_status')).toBe(0);
    expect(calls('rec_accompany_status_batch')).toBe(0);
    expect(net.tables).toEqual([]);
    for (const id of net.people) {
      expect(client.getQueryState(queryKeys.accompany.status(VIEWER, id))?.isInvalidated).toBe(false);
    }
  });

  it('reads back only the status with the blocked account itself — the one edge a block tears down', async () => {
    await mountHome();
    net.rpc = [];
    net.suggest = [];

    act(() => invalidateAfterBlockChange(client, VIEWER, 'p1'));
    await settle(120);

    expect(ranking()).toEqual(['communities', 'people']);
    expect(net.rpc.filter((call) => call.name === 'rec_accompany_status').map((call) => call.args.p_user_id)).toEqual(['p1']);
  });
});

describe('the other lists with accompany buttons', () => {
  it('Search: one status request for the whole list, none per row', async () => {
    net.followed = new Set(['p2']);
    await mount(<SearchPeople ids={['p1', 'p2', 'p3', 'p4']} />);
    await until(() => Boolean(button('stopAccompanying Person p2')));
    await settle(60);

    expect(calls('rec_accompany_status_batch')).toBe(1);
    expect(calls('rec_accompany_status')).toBe(0);
    expect(button('accompany Person p1')).not.toBeNull();
  });

  it('Companheiros: each row already says whether the viewer accompanies it, so no button asks', async () => {
    net.followed = new Set(['c2']);
    await mount(<CompanionsListSheet userId="profile-x" kind="companions" open onClose={() => undefined} />);
    await until(() => Boolean(button('stopAccompanying Person c2')));
    await settle(60);

    expect(net.rpc.map((call) => call.name)).toEqual(['list_companions']);
    expect(button('accompany Person c1')).not.toBeNull();
    expect(button('accompany Person c3')).not.toBeNull();
  });

  it('Companheiros reopened ten minutes later: one request, for the list — no row asks for its own', async () => {
    // The sheet stays mounted on the profile while closed; its rows' statuses leave the cache
    // five minutes after the rows do (sensitiveQueryOptions), the list does not.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      net.followed = new Set(['c2']);
      const sheet = (open: boolean) => (
        <QueryClientProvider client={client}><MemoryRouter>
          <CompanionsListSheet userId="profile-x" kind="companions" open={open} onClose={() => undefined} />
        </MemoryRouter></QueryClientProvider>
      );
      await mount(<CompanionsListSheet userId="profile-x" kind="companions" open onClose={() => undefined} />);
      await until(() => Boolean(button('stopAccompanying Person c2')));
      await act(async () => root.render(sheet(false)));
      await until(() => !button('stopAccompanying Person c2')); // its exit animation has let the rows go
      await act(async () => { vi.advanceTimersByTime(10 * 60_000); });
      expect(client.getQueryData(queryKeys.accompany.status(VIEWER, 'c2'))).toBeUndefined();

      net.rpc = [];
      await act(async () => root.render(sheet(true)));
      await until(() => net.rpc.length > 0 && Boolean(button('stopAccompanying Person c2')));
      await settle(60);

      expect(net.rpc.map((call) => call.name)).toEqual(['list_companions']);
      expect(button('accompany Person c1')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
